import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  Injector,
  input,
  provideZonelessChangeDetection,
  signal,
} from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { ODataClient } from '../client';
import { provideODataClient } from '../module';
import { ODataEntitySetResource } from '../resources';
import { Person, TRIPPIN_NAMESPACE, TripPinConfig } from '../trippin.config';
import { ODataCollection } from './collection';
import { ODataModel } from './model';
import { ModelInterface } from './options';

type PersonModel = ODataModel<Person> & ModelInterface<Person>;
type PeopleCollection = ODataCollection<Person, PersonModel>;

const RUSSELL = {
  UserName: 'russellwhyte',
  FirstName: 'Russell',
  AddressInfo: [{ Address: 'A', City: { Name: 'Boise' } }],
};

@Component({
  selector: 'lib-person',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `{{ person().FirstName }}|{{ person().isModified() }}|{{ person().loading() }}`,
})
class PersonComponent {
  person = input.required<PersonModel>();
}

@Component({
  selector: 'lib-people',
  imports: [PersonComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `{{ people().length }}
    @for (p of people().models(); track p.UserName) {
      [<lib-person [person]="p" />]
    }`,
})
class PeopleComponent {
  people = input.required<PeopleCollection>();
}

describe('Signals in models', () => {
  let client: ODataClient;
  let people: ODataEntitySetResource<Person>;
  let http: HttpTestingController;

  beforeEach(async () => {
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        provideODataClient({ config: TripPinConfig }),
        provideHttpClient(),
        provideHttpClientTesting(),
      ],
    });
    client = TestBed.inject(ODataClient);
    await client.initialize();
    http = TestBed.inject(HttpTestingController);
    people = client.entitySet<Person>('People', `${TRIPPIN_NAMESPACE}.Person`);
  });

  afterEach(() => http.verify());

  const loaded = (data: any = RUSSELL) =>
    people.entity().asModel(data, { reset: true }) as PersonModel;
  const collection = (names = ['b', 'a']) =>
    people.asCollection(
      names.map((UserName) => ({ UserName, FirstName: UserName, LastName: UserName })),
      { reset: true },
    ) as PeopleCollection;
  /** A computed that counts how many times it runs. */
  const counted = <R>(fn: () => R) => {
    const counter = { runs: 0 };
    const value = computed(() => {
      counter.runs++;
      return fn();
    });
    return Object.assign(counter, { value });
  };
  const runEffect = (fn: () => void) => {
    effect(fn, { injector: TestBed.inject(Injector) });
    TestBed.tick();
  };

  describe('models', () => {
    it('should update a computed on assignment, assign and reset', () => {
      const model = loaded();
      const name = computed(() => model.FirstName);
      const modified = computed(() => model.isModified());
      expect([name(), modified()]).toEqual(['Russell', false]);
      model.FirstName = 'R';
      expect([name(), modified()]).toEqual(['R', true]);
      model.assign({ FirstName: 'S' });
      expect(name()).toBe('S');
      model.reset();
      expect([name(), modified()]).toEqual(['Russell', false]);
    });

    it('should notice that a created model is saved and a removed one restored', () => {
      const model = people
        .entity()
        .asModel({ ...RUSSELL, LastName: 'W', AddressInfo: [] }) as PersonModel;
      const modified = computed(() => model.isModified());
      expect(modified()).toBe(true);
      model.save({ method: 'create' }).subscribe();
      http
        .expectOne((r) => r.method === 'POST')
        .flush({ ...RUSSELL, LastName: 'W', AddressInfo: [] });
      expect(modified()).toBe(false);

      const col = collection();
      const colModified = computed(() => col.isModified());
      col.remove(col.first()!, { server: false }).subscribe();
      expect(colModified()).toBe(true);
      col.reset();
      expect(colModified()).toBe(false);
    });

    it('should notice silent and nested changes', () => {
      const model = loaded();
      const json = computed(() => JSON.stringify(model.toJson()));
      const city = computed(() => model.get('AddressInfo[0].City.Name'));
      const revision = computed(() => model.revision());
      expect(json()).toContain('Boise');
      expect([city(), revision()]).toEqual(['Boise', 0]);
      model.set('AddressInfo[0].City.Name', 'Paris');
      expect(json()).toContain('Paris');
      expect(city()).toBe('Paris');
      expect(revision()).toBeGreaterThan(0);
      model.assign({ FirstName: 'Quiet' }, { silent: true });
      expect(json()).toContain('Quiet');
    });

    it('should notice an attribute that did not exist', () => {
      const model = loaded({ UserName: 'x' });
      const name = computed(() => model.FirstName);
      expect(name()).toBeUndefined();
      model.FirstName = 'X';
      expect(name()).toBe('X');
    });

    it('should not notify when the same value is assigned', () => {
      const model = loaded();
      const name = counted(() => model.FirstName);
      name.value();
      model.FirstName = 'Russell';
      model.assign({ FirstName: 'Russell' });
      name.value();
      expect(name.runs).toBe(1);
    });

    it('should have the new value in the computed when events are triggered', () => {
      const model = loaded();
      const name = computed(() => model.FirstName);
      name();
      const seen: any[] = [];
      model.events$.subscribe(() => seen.push(name()));
      model.FirstName = 'New';
      expect(seen).toEqual(['New']);
    });

    it('should clean isModified after save, even with the same data', () => {
      const model = loaded({ UserName: 'x', FirstName: 'X' });
      const modified = computed(() => model.isModified());
      const etag = computed(() => model.annots().etag);
      model.FirstName = 'Y';
      expect(modified()).toBe(true);
      expect(etag()).toBeUndefined();
      const revision = model.revision();
      model.save({ validate: false }).subscribe();
      http.expectOne(() => true).flush({ '@odata.etag': 'W/"2"', UserName: 'x', FirstName: 'Y' });
      expect(modified()).toBe(false);
      expect(etag()).toBe('W/"2"');
      expect(model.revision()).toBe(revision);
    });

    it('should create models inside a computed, also from the pool', () => {
      const entity = signal(RUSSELL);
      const model = counted(() => loaded(entity()));
      const a = computed(() => model.value().FirstName);
      const b = counted(() => loaded(entity()).FirstName);
      expect([a(), b.value()]).toEqual(['Russell', 'Russell']);
      const runs = [model.runs, b.runs];
      expect([a(), b.value(), a(), b.value()].every((n) => n === 'Russell')).toBe(true);
      expect([model.runs, b.runs]).toEqual(runs);
      entity.set({ ...RUSSELL, FirstName: 'Other' });
      expect([a(), b.value()]).toEqual(['Other', 'Other']);
    });

    it('should create missing nested values while reading', () => {
      const model = loaded({ UserName: 'x' });
      const friends = counted(() => model.getAttribute<Person>('Friends'));
      const first = friends.value();
      expect(first).toBeInstanceOf(ODataCollection);
      expect(friends.value()).toBe(first);
      expect(friends.runs).toBe(1);
    });

    it('should not run again an effect that fetches or saves', () => {
      const model = loaded();
      let runs = 0;
      runEffect(() => {
        runs++;
        model.fetch().subscribe();
        model.asEntity((m) => m.save({ validate: false })).subscribe();
      });
      http
        .match(() => true)
        .forEach((r, i) => r.flush({ UserName: 'russellwhyte', FirstName: `n${i}` }));
      TestBed.tick();
      TestBed.tick();
      expect(runs).toBe(1);
      expect(model.FirstName).toBe('n1');
    });
  });

  describe('collections', () => {
    it('should notice added, removed and sorted models', () => {
      const col = collection();
      const names = computed(() => col.map((m) => m.UserName).join());
      const length = computed(() => col.length);
      expect(names()).toBe('b,a');
      col.sort([{ field: 'UserName' }]);
      expect(names()).toBe('a,b');
      const c = loaded({ UserName: 'c' });
      col.add(c, { server: false }).subscribe();
      expect([names(), length()]).toEqual(['a,b,c', 3]);
      col.remove(c, { server: false }).subscribe();
      expect(length()).toBe(2);
      col.clear();
      expect(length()).toBe(0);
    });

    it('should notice changes in its models', () => {
      const col = collection();
      const modified = computed(() => col.isModified());
      const revision = computed(() => col.revision());
      expect([modified(), revision()]).toEqual([false, 0]);
      col.first()!.FirstName = 'New';
      expect(modified()).toBe(true);
      expect(revision()).toBeGreaterThan(0);
    });

    it('should notice the count and the entities of a fetch', () => {
      const col = collection([]);
      const count = computed(() => col.annots().count);
      const length = computed(() => col.length);
      expect([count(), length()]).toEqual([undefined, 0]);
      let runs = 0;
      runEffect(() => {
        runs++;
        col.fetch({ withCount: true }).subscribe();
      });
      http.expectOne(() => true).flush({ '@odata.count': 9, value: [{ UserName: 'z' }] });
      TestBed.tick();
      expect([count(), length(), runs]).toEqual([9, 1, 1]);
    });

    it('should clean isModified after save', () => {
      const col = collection();
      const modified = computed(() => col.isModified());
      col.first()!.FirstName = 'New';
      expect(modified()).toBe(true);
      col.save().subscribe();
      http.expectOne(() => true).flush(null, { status: 204, statusText: 'No Content' });
      expect(modified()).toBe(false);
    });
  });

  describe('loading', () => {
    it('should be true from the subscription until the response', () => {
      const model = loaded();
      const loading = computed(() => model.loading());
      const fetch$ = model.fetch();
      expect(loading()).toBe(false);
      fetch$.subscribe();
      expect(loading()).toBe(true);
      http.expectOne(() => true).flush(RUSSELL);
      expect(loading()).toBe(false);
    });

    it('should be false after an error or a cancellation', () => {
      const col = collection();
      const loading = computed(() => col.loading());
      col.fetch().subscribe({ error: () => {} });
      const other = col.fetch().subscribe();
      expect(loading()).toBe(true);
      http.match(() => true)[0].flush('', { status: 500, statusText: 'Broken' });
      expect(loading()).toBe(true);
      other.unsubscribe();
      expect(loading()).toBe(false);
    });
  });

  it('should update OnPush zoneless components', async () => {
    const col = collection();
    const fixture = TestBed.createComponent(PeopleComponent);
    fixture.componentRef.setInput('people', col);
    await fixture.whenStable();
    const text = () => fixture.nativeElement.textContent.replace(/\s/g, '');
    expect(text()).toBe('2[b|false|false][a|false|false]');

    col.first()!.FirstName = 'New';
    await fixture.whenStable();
    expect(text()).toBe('2[New|true|false][a|false|false]');

    col.remove(col.last()!, { server: false }).subscribe();
    await fixture.whenStable();
    expect(text()).toBe('1[New|true|false]');
  });
});
