# Models and collections

`ODataModel` and `ODataCollection` are rich wrappers around entities. They keep track of
changes, validate values with the schema, emit events and know how to save themselves.

## Declaring a model

```typescript
import { Model, ModelField, ODataCollection, ODataModel } from 'angular-odata';

@Model()
export class PersonModel<E extends Person> extends ODataModel<E> {
  @ModelField()
  declare UserName: string;
  @ModelField()
  declare FirstName: string;
  @ModelField()
  declare LastName: string;
  @ModelField()
  declare Friends: ODataCollection<Person, PersonModel<Person>>;
}

export class PersonCollection<E extends Person, M extends PersonModel<E>> extends ODataCollection<
  E,
  M
> {}
```

Register the classes in the API configuration so that the client uses them for the type:

```typescript
const config: ODataApiConfig = {
  serviceRootUrl: '...',
  models: { 'Microsoft.OData.SampleService.Models.TripPin.Person': PersonModel },
  collections: { 'Microsoft.OData.SampleService.Models.TripPin.Person': PersonCollection },
};
```

`@ModelField()` accepts `name` (the server property name, when it differs from the class
property), `default`, `required`, `concurrency` and validation rules (`minLength`,
`maxLength`, `min`, `max`, `pattern`). The
[code generator](code-generation.html) writes these classes for you.

## Using models

These examples come from the demo application, which uses the generated TripPin API:

```typescript
import { firstValueFrom } from 'rxjs';

const peopleService = inject(PeopleService);

// Fetch, change and save
const scott = peopleService.personModel({ UserName: 'scottketchum' });
await firstValueFrom(scott.fetch());
scott.Gender = PersonGender.Female;
scott.hasChanged(); // true
await firstValueFrom(scott.save()); // PUT or PATCH; POST when the model is new

// Delete
await firstValueFrom(scott.destroy());
```

A model has its own query options. Expanded navigation properties become models and
collections:

```typescript
const scott = peopleService.personModel({ UserName: 'scottketchum' });
scott.query((q) => q.expand(({ e, t }) => e().field(t.Friends)));
await firstValueFrom(scott.fetch());
scott.Friends?.forEach((friend) => console.log(friend.FirstName));
```

### Models reached through another model

A model loaded through a navigation property keeps the path it was loaded from: the friends
of Scott are addressed through `People('scottketchum')/Friends`. `asEntity()` runs a callback
in which the model is bound to its own entity set instead:

```typescript
const friend = scott.Friends?.first();
if (friend) {
  friend.Gender = PersonGender.Female;
  console.log(friend.resource()?.toString()); // A path through People('scottketchum')/Friends
  await firstValueFrom(friend.asEntity((f) => f.save())); // Saved through the People entity set
}
```

Other useful methods:

| Method                                                   | Description                                                         |
| -------------------------------------------------------- | ------------------------------------------------------------------- |
| `isNew()`                                                | `true` when the model has no key.                                   |
| `isValid()`, `validate()`                                | Validate the values against the schema.                             |
| `toEntity()`, `toJson()`                                 | Convert the model to a plain object.                                |
| `assign(values)`, `reset()`, `clear()`                   | Change or reset the values.                                         |
| `query((q) => ...)`                                      | Change the query options used by `fetch()`.                         |
| `fetchNavigationProperty(name, 'model' \| 'collection')` | Fetch a navigation property as a model or collection.               |
| `clone({ deep? })`                                       | Copy the model (see [Cloning](#cloning)).                           |
| `revision()`                                             | Revision of the data (see [Detecting changes](#detecting-changes)). |
| `loading()`                                              | `true` while there are requests in progress.                        |

### References and foreign keys

When the metadata declares the foreign key of a navigation property (`ReferentialConstraint`),
the model keeps both in line:

```typescript
order.Customer = acme; // order.CustomerId is the key of acme
order.CustomerId = 2; // order.Customer is the customer 2
order.Customer = null; // order.CustomerId is null
```

If the customer 2 was not loaded, `order.Customer` only has its key: call `fetch()` to get the
rest. The entities are replaced, never changed into another one: a reference to the previous
customer still is that customer.

A foreign key that is part of the key of the model is not cleared.

### Resetting changes

`reset()` goes back to the last data known from the server: what was loaded, fetched (also with
the generated `Trips$()`) or saved. In a model it includes the complex values, such as
`AddressInfo`. The entities of navigation properties keep their own changes, unless you pass
`include_navigation: true` for a deep reset:

```typescript
person.reset(); // FirstName, AddressInfo...
person.reset({ path: 'Trips' }); // Only the trips
person.reset({ include_navigation: true }); // The person, the trips, the friends...
```

The model pool shares the entities: a deep reset also discards the changes that other parts of the
application made in them.

In a collection, `reset()` discards the added models, restores the removed ones in their original
position and resets the changed ones. It accepts `include_navigation` too.

`fetch()` replaces the content of the collection with the answer of the server, so it discards the
pending additions and removals: a model removed with `server: false` comes back if the server still
returns it. Save the collection first, or pass `remove: false` to keep the models that are not in
the answer.

### Cloning

`clone()` returns a new model outside the model pool. Every attribute of the copy is unchanged
and holds the current value of the original, pending changes included, so `isModified()` is
`false` on the copy. The copy gets its own client id but `equals()` still matches it by key.

By default the copy is **shallow**: primitive values are copied, but nested models and
collections (navigation properties and complex types) are the same instances as in the
original. Pass `deep: true` to clone the whole tree; the nested copies belong to the clone and
the original, its children and the pool are left untouched.

```typescript
const shallow = russell.clone();
shallow.Photo === russell.Photo; // true

const deep = russell.clone({ deep: true });
deep.Photo === russell.Photo; // false
deep.Photo.Name = 'Other'; // russell.Photo is unchanged
```

Collections work the same way: `collection.clone()` shares the models and
`collection.clone({ deep: true })` clones them. Removed entries are left out of the copy.

### Detecting changes

A model can keep its key, and even be the same instance (the model pool reuses it), while its
data changes: a value was assigned or the server returned fresh data. `equals()` tells whether
two models are the same entity; `revision()` tells whether the data of a model changed.

`revision()` starts at 0 and grows every time a value of the model changes, also with
`silent: true`, and every time a nested model or collection changes. Assigning or fetching the
same data leaves it as it is. Collections have `revision()` too: it grows when models are added,
removed or moved, or when the data of one of them changes.

```typescript
const revision = russell.revision();
await firstValueFrom(russell.fetch());
if (russell.revision() !== revision) {
  // Fresh data from the server
}
```

Only compare revisions of the same instance; the size of the step is not meaningful. To know
what changed, keep a clone and compare the serialized data:

```typescript
const snapshot = russell.clone({ deep: true });
// ...
if (russell.revision() !== revision) {
  const changed = !Types.isEqual(russell.toJson(), snapshot.toJson());
}
```

A change made with `silent: true` directly on a nested model is not reported to the models that
hold it until the next change that goes through them.

## Using collections

```typescript
const airports = inject(AirportsService).collection();
airports.query((q) => q.orderBy('Name'));
await firstValueFrom(airports.fetch({ withCount: true }));
console.log(airports.models());
airports.forEach((airport) => console.log(airport.Name));
```

Collections have array-like methods (`map`, `filter`, `find`, `reduce`, `some`, `every`,
`forEach`, `first`, `last`), change methods (`add`, `remove`, `create`, `set`, `reset`), and
the fetch methods `fetch`, `fetchAll`, `fetchMany` and `fetchOne`.

## Generated accessors

For each field, the [code generator](code-generation.html) adds helper methods to the model
class. For a field named `Friends`:

| Method               | Returns                                                                |
| -------------------- | ---------------------------------------------------------------------- |
| `$$Friends()`        | The resource of the property or navigation property.                   |
| `$Friends()`         | The current value, as a model or collection for navigation properties. |
| `Friends$(options?)` | An observable that fetches the value from the server.                  |
| `Friends$$(model)`   | Sets the reference (`$ref`) of a navigation property.                  |

```typescript
scott.Friends$().subscribe((friends) => console.log(friends?.models()));
```

## Signals

Reading a model or a collection in a template, `computed` or `effect` is reactive. See
[Signals](signals.html).

## Events

Models and collections emit events through `events$`:

```typescript
import { ODataModelEventType } from 'angular-odata';

russell.events$.subscribe((event) => {
  if (event.type === ODataModelEventType.Change) {
    console.log(event.value, event.previous);
  }
});
```

The event types are `change`, `reset`, `update`, `sort`, `destroy`, `add`, `remove`,
`invalid`, `request`, `sync` and `attach`.
