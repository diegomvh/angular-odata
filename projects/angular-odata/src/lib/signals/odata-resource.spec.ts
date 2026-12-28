import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import {
  ApplicationRef,
  Injector,
  provideZonelessChangeDetection,
  runInInjectionContext,
  signal,
} from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { ODataInMemoryCache } from '../cache';
import { ODataClient } from '../client';
import { provideODataClient } from '../module';
import { Person, TRIPPIN_NAMESPACE, TripPinConfig } from '../trippin.config';
import { odataResource } from './odata-resource';

const PERSON_TYPE = `${TRIPPIN_NAMESPACE}.Person`;
const page = (names: string[], extra: object = {}) => ({
  '@odata.context': 'http://x/$metadata#People',
  ...extra,
  value: names.map((UserName) => ({ UserName })),
});

describe('odataResource', () => {
  let client: ODataClient;
  let http: HttpTestingController;
  let injector: Injector;

  const setup = async (config = TripPinConfig) => {
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        provideODataClient({ config }),
        provideHttpClient(),
        provideHttpClientTesting(),
      ],
    });
    client = TestBed.inject(ODataClient);
    await client.initialize();
    http = TestBed.inject(HttpTestingController);
    injector = TestBed.inject(Injector);
  };
  const run = <R>(fn: () => R) => runInInjectionContext(injector, fn);
  const people = () => client.entitySet<Person>('People', PERSON_TYPE);
  /** Let the resource start its request. */
  const tick = async () => {
    TestBed.tick();
    await Promise.resolve();
  };
  const stable = () => TestBed.inject(ApplicationRef).whenStable();
  const names = (value: Person[] | undefined) => value?.map((p) => p.UserName);

  afterEach(() => http.verify());

  it('should fetch the entities and expose the annotations', async () => {
    await setup();
    const res = run(() => odataResource(() => people(), { withCount: true }));
    await tick();
    expect(res.isLoading()).toBe(true);
    expect(res.value()).toBeUndefined();
    expect(res.annots()).toBeUndefined();
    http
      .expectOne((r) => r.urlWithParams.includes('count=true'))
      .flush(page(['a', 'b'], { '@odata.count': 7 }));
    await stable();
    expect(names(res.value())).toEqual(['a', 'b']);
    expect(res.annots()?.count).toBe(7);
    expect(res.status()).toBe('resolved');
  });

  it('should cancel the request in progress when a signal changes', async () => {
    await setup();
    const skip = signal(10);
    const res = run(() => odataResource(() => people().query((q) => q.skip(skip()))));
    await tick();
    const first = http.expectOne((r) => r.urlWithParams.includes('skip=10'));
    skip.set(20);
    await tick();
    expect(first.cancelled).toBe(true);
    http.expectOne((r) => r.urlWithParams.includes('skip=20')).flush(page(['c']));
    await stable();
    expect(names(res.value())).toEqual(['c']);
  });

  it('should not repeat an identical request', async () => {
    await setup();
    const filter = signal({ top: 5 });
    const res = run(() => odataResource(() => people().query((q) => q.top(filter().top))));
    await tick();
    http.expectOne(() => true).flush(page(['a']));
    await stable();
    filter.set({ top: 5 });
    await tick();
    http.expectNone(() => true);
    expect(res.status()).toBe('resolved');
  });

  it('should follow a resource instance mutated by the request function', async () => {
    await setup();
    const shared = people();
    const top = signal(1);
    run(() => odataResource(() => shared.query((q) => q.top(top()))));
    await tick();
    http.expectOne((r) => r.urlWithParams.includes('top=1')).flush(page(['a']));
    await stable();
    top.set(2);
    await tick();
    http.expectOne((r) => r.urlWithParams.includes('top=2')).flush(page(['a', 'b']));
    await stable();
  });

  it('should be idle without a resource', async () => {
    await setup();
    const key = signal<string | undefined>(undefined);
    const res = run(() =>
      odataResource(() => {
        const name = key();
        return name === undefined ? undefined : people().entity(name);
      }),
    );
    await tick();
    expect(res.status()).toBe('idle');
    key.set('scott');
    await tick();
    http.expectOne((r) => r.url.endsWith("People('scott')")).flush({ UserName: 'scott' });
    await stable();
    expect(res.value()?.UserName).toBe('scott');
  });

  it('should expose errors and recover with reload', async () => {
    await setup();
    const res = run(() => odataResource(() => people()));
    await tick();
    http.expectOne(() => true).flush('no', { status: 500, statusText: 'Broken' });
    await stable();
    expect(res.status()).toBe('error');
    expect(res.error()).toBeDefined();
    expect(res.annots()).toBeUndefined();
    expect(res.hasValue()).toBe(false);
    expect(res.reload()).toBe(true);
    await tick();
    http.expectOne(() => true).flush(page(['a']));
    await stable();
    expect(names(res.value())).toEqual(['a']);
  });

  it('should use the default value and accept an injector', async () => {
    await setup();
    const res = odataResource(() => people(), { defaultValue: [], injector });
    expect(res.value().length).toBe(0);
    await tick();
    http.expectOne(() => true).flush(page(['a']));
    await stable();
    expect(res.value().length).toBe(1);
  });

  it('should fetch navigation properties by response type', async () => {
    await setup();
    const friends = () => people().entity('scott').navigationProperty<Person>('Friends');
    const res = run(() => odataResource(friends, { responseType: 'entities' }));
    // @ts-expect-error The response type of a navigation property is required
    const invalid = () => odataResource(friends);
    expect(invalid).toBeDefined();
    await tick();
    http.expectOne((r) => r.url.endsWith("People('scott')/Friends")).flush(page(['a']));
    await stable();
    expect(names(res.value())).toEqual(['a']);
  });

  it('should show the cached value and then the one from the network', async () => {
    await setup({ ...TripPinConfig, cache: new ODataInMemoryCache() });
    const options = { fetchPolicy: 'cache-and-network' as const };
    people().fetch(options).subscribe();
    http.expectOne(() => true).flush(page(['old']));

    const res = run(() => odataResource(() => people(), options));
    await tick();
    const request = http.expectOne(() => true);
    await Promise.resolve();
    expect(names(res.value())).toEqual(['old']);
    request.flush(page(['new']));
    await stable();
    expect(names(res.value())).toEqual(['new']);
  });
});
