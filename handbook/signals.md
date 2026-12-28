# Signals

The library works with signals, `OnPush` components and zoneless applications. There are two
ways to use it, and they can be combined:

- `odataResource()` fetches plain entities and follows the signals it reads.
- Models and collections are reactive: a template, `computed` or `effect` that reads them
  updates when they change.

## Reactive queries

`odataResource()` receives a function that returns the resource to fetch:

```typescript
import { odataResource } from 'angular-odata';

@Component({
  selector: 'app-people',
  template: `
    @if (people.isLoading()) {
      <p>Loading…</p>
    }
    @if (people.error()) {
      <button (click)="people.reload()">Try again</button>
    } @else {
      @for (person of people.value(); track person.UserName) {
        <p>{{ person.FirstName }}</p>
      }
      <p>Total: {{ people.annots()?.count }}</p>
    }
    <button (click)="page.set(page() + 1)">Next</button>
  `,
})
export class PeopleComponent {
  private service = inject(PeopleService);
  page = signal(0);

  people = odataResource(
    () =>
      this.service.entities().query((q) => {
        q.top(10);
        q.skip(this.page() * 10);
      }),
    { withCount: true },
  );
}
```

When `page` changes, the request in progress is cancelled and the new page is fetched. When the
signals change but the resulting resource is the same, there is no new request.

The result is an Angular `ResourceRef` (`value`, `status`, `error`, `isLoading`, `hasValue`,
`reload`, `set`, `update`) with one more signal, `annots`, that holds the OData annotations.

| Resource            | `value()`                                        |
| ------------------- | ------------------------------------------------ |
| Entity set          | `T[]`, or `undefined` while there is no response |
| Entity, singleton   | `T`, `null`, or `undefined` before the response  |
| Navigation property | Depends on `responseType`, which is required     |

- Return `undefined` from the function to make no request, for example while there is no key.
- Pass `defaultValue: []` to have an array from the start.
- Pass `injector` to call it outside of an injection context.
- The other options are the options of `fetch()`. `reload()` uses the same `fetchPolicy`, so
  with `cache-first` it can answer from the cache.
- As in every Angular resource, `value()` throws in the `error` state. Check `error()` or
  `hasValue()` first.

```typescript
userName = input<string>();

person = odataResource(() => {
  const userName = this.userName();
  return userName ? this.service.entity(userName) : undefined;
});

friends = odataResource(
  () => this.service.entity('russellwhyte').navigationProperty<Person>('Friends'),
  { responseType: 'entities', defaultValue: [] },
);
```

`odataResource()` is built on `rxResource`, which is experimental in Angular 21 and stable since
Angular 22.

## Reactive models and collections

There is nothing to enable. Read the model as usual:

```typescript
@Component({
  selector: 'app-person',
  template: `
    <p>{{ person().FirstName }}</p>
    <button [disabled]="!person().isModified() || person().loading()" (click)="save()">Save</button>
  `,
})
export class PersonComponent {
  person = input.required<PersonModel<Person>>();

  save() {
    this.person().save().subscribe();
  }
}
```

These reads are reactive:

- Models: the fields, `get()`, `getAttribute()`, `key()`, `isModified()`, `toEntity()`,
  `toJson()`, `validate()`, `annots()`, `revision()` and `loading()`.
- Collections: `models()`, `length`, the iterator and the array-like methods, `toEntities()`,
  `toJson()`, `isModified()`, `annots()`, `revision()` and `loading()`.

Each model and each collection has one signal, so a change in any field of a model updates
everything that reads that model. Wrap an expensive derivation in a `computed` that returns a
primitive to stop the update there.

Changes made with `silent: true` do not trigger events, but they do update signals.

### Loading state

`loading()` is `true` while the model or the collection has requests in progress. It starts with
the subscription, not with the call to `fetch()`, and ends with the response, an error or the
cancellation.

### The instance does not change

A model changes in place, so a signal or `computed` that only returns the model does not notify
when a field changes. Read the fields where you need them:

```typescript
person = signal(model);

// Does not run again when FirstName changes: it only reads the reference
effect(() => console.log(this.person()));

// Runs again
effect(() => console.log(this.person().FirstName));
```

### Reading and writing

Methods that change a model or make requests do not register dependencies, so it is safe to call
them from an `effect` or to create a model in a `computed`:

```typescript
model = computed(() => this.service.model(this.entity()));
```

What is not reactive: the query options (`query()`), the attached resource and properties that
are not fields of the model. To fetch again when a signal changes, use `odataResource()` or an
`effect`.

## Signal Forms

Signal Forms need a signal with plain data. Do not give them a model: convert it, and assign the
result when you save.

```typescript
data = linkedSignal(() => this.person().toEntity() as Person);
personForm = form(this.data);

save() {
  this.person().assign(this.data());
  this.person().save().subscribe();
}
```

With `linkedSignal`, a change in the model replaces what the user typed. Use
`signal(model.toEntity())` to take the values only once.
