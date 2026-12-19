# Code generation

The library includes Angular schematics that read a `$metadata` document and generate a
typed client.

The XML parsers accept any prefix (or a default namespace) for the standard EDMX
and EDM namespace URIs. Bound operations use their first parameter as the binding
parameter, whatever its name. CSDL `TypeDefinition` references are mapped to their
underlying primitive TypeScript types in generated properties and operation
signatures; static metadata retains the definitions and their facets.

## `apigen`

```bash
ng generate angular-odata:apigen --name=TripPin --metadata='https://services.odata.org/V4/TripPinServiceRW/$metadata'
```

| Option              | Description                                                                                                                            |
| ------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| `name`              | Name of the generated API. Also used for the folder and the file names. Required.                                                      |
| `metadata`          | URL of the `$metadata` document. Required. The service root URL is derived from it.                                                    |
| `path`              | Folder in which to create the API. Defaults to the source folder of the project.                                                       |
| `project`           | Angular project. Defaults to the current project.                                                                                      |
| `models`            | Generate model and collection classes. Default: `true`.                                                                                |
| `staticMetadata`    | Save the metadata to `metadata.json` and build the configuration from it, instead of fetching `$metadata` at startup. Default: `true`. |
| `nullableByDefault` | Treat omitted `Nullable` on single-valued properties as nullable and honor callable parameter nullability. Default: `false` for compatibility. |

OData CSDL 4.0 defaults omitted `Nullable` to `true` for single-valued structural and navigation
properties. Enable `nullableByDefault` to opt into this behavior. An omitted or explicitly true
facet then generates an optional property whose value type includes `null`; explicit
`Nullable="false"` remains required and non-nullable. The `?` marks property presence, while
`| null` marks value nullability.

```xml
<Property Name="label" Type="Edm.String" />
```

```typescript
// Default (legacy)
label: string;

// With nullableByDefault: true
label?: string | null;
```

The option does not change collection types: collection nullability concerns elements, and
omitting the facet does not make the collection itself nullable. Nullable collection-element typing
is not changed here. Callable return types are also unchanged. See [OData CSDL 4.0
§6.2.1 and §7.1.3](https://docs.oasis-open.org/odata/odata/v4.0/odata-v4.0-part3-csdl.html#_Attribute_Nullable)
and [PR #107](https://github.com/diegomvh/angular-odata/pull/107), which added handling for
explicit `Nullable="true"`.

For callable input parameters, the default legacy mode ignores nullability facets, including
explicit `Nullable="true"`. With `nullableByDefault: true`, omitted or explicitly true facets
add `| null` to single values or to collection elements; explicit `Nullable="false"` remains
non-nullable. Collections themselves are never nullable. A parameter's `OptionalParameter`
annotation and overload presence continue to determine whether it can be omitted, independently
of whether it accepts `null`.
When overloads of one operation and binding declare different parameter types or facets, the
opt-in mode also generates one signature per overload instead of merging the first declaration of
each parameter. Leaving the option disabled preserves legacy callable parameter types. Enabling it and regenerating
may widen input signatures, which can affect type assignments and overrides. See
[OData CSDL 4.0 §12.4.3](https://docs.oasis-open.org/odata/odata/v4.0/odata-v4.0-part3-csdl.html#_Toc453752594).
Runtime serialization enforces callable nullability independently of this generation option;
see [Functions and actions](resources.html#functions-and-actions).

The schematic creates a folder named after the API. For TripPin, the demo application has:

```
trip-pin/
  index.ts                 # Barrel: import everything from './trip-pin'
  trip-pin.config.ts       # TripPinConfig: the ODataApiConfig
  trip-pin.module.ts       # TripPinModule: provides every generated service
  metadata.json            # When staticMetadata is true
  Microsoft/OData/SampleService/Models/TripPin/   # One folder per schema namespace
    person.entity.ts       # interface Person
    person.model.ts        # class PersonModel
    person.collection.ts   # class PersonCollection
    person-gender.enum.ts  # enum PersonGender
    location.complex.ts    # interface Location (complex type)
    people.service.ts      # class PeopleService (entity set)
    me.service.ts          # class MeService (singleton)
    default-container.service.ts   # Unbound functions and actions
```

Models and collections are generated only when `models` is `true`.

Register the generated configuration:

```typescript
import { provideODataClient } from 'angular-odata';
import { TripPinConfig } from './trip-pin';

export const appConfig: ApplicationConfig = {
  providers: [provideODataClient({ config: TripPinConfig })],
};
```

## Custom code

The generated files contain `// #region Custom` and `// #endregion Custom` blocks. Put your
own code inside them: when you run the schematic again, it keeps the content of these blocks
and overwrites everything else. If the number of blocks in the new file differs from the old
one, the schematic prints a warning and does not keep them.

## `metadata`

The `metadata` schematic downloads a `$metadata` document and saves it as JSON:

```bash
ng generate angular-odata:metadata --url='https://services.odata.org/V4/TripPinServiceRW/$metadata'
```
