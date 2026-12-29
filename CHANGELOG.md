# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- `ODataModel.revision()` and `ODataCollection.revision()` to detect changes in the data of the
  same instance, including pooled models refreshed from the server
- Models and collections are reactive: reading them in a template, `computed` or `effect` updates
  it when they change, also in `OnPush` and zoneless applications
- `odataResource()` to fetch resources that depend on signals, with the value, annotations, loading
  state and errors as signals
- `ODataModel.loading()` and `ODataCollection.loading()`
- `include_navigation` option in the `reset()` of models and collections, to also reset the entities of
  the navigation properties
- `isEqualTo()` in the annotations; `update()` returns whether an annotation changed

### Changed

- **Breaking:** `ODataModel.clone()` and `ODataCollection.clone()` are shallow by default and
  share nested models and collections; pass `{ deep: true }` to clone the whole tree
- **Breaking:** Angular 21 or later is required
- The library is built with Angular 22 and `@angular/build:library` instead of `ng-packagr`; the
  package declares `"type": "module"`
- **Breaking:** `loading` is now a method of the models. Models created from the metadata rename a
  field with that name to `loading_`; a field declared in a model class hides the method
- Clones are clean: every attribute and entry is unchanged and holds the current value

### Fixed

- Deep clones no longer take nested entities from the model pool nor reparent them away from
  the original
- The client id is no longer taken as a dynamic property when assigning to open types
- `ODataCollection.reset()` restores removed models as unchanged, without their pending changes and
  in their original position
- `ODataModel.reset()` also discards the changes made inside complex values, and no longer duplicates
  the events of nested values
- Values fetched with `fetchAttribute()` (the generated `Trips$()`) are no longer pending changes, so
  `reset()` keeps them; the model emits `reset` instead of `update`, like `fetch()`
- Models are unchanged after saving them when they had local complex values or collections
- `setReference()` and `setAttribute()` keep the given model instead of the response of the server
- `reset({ path })` works when the path is a nested model or collection
- `isModified({ include_navigation: true })` no longer overflows the stack with models that reference
  each other
- Models removed locally that come back with `fetch()` or `assign()` are linked to the collection
  again, and `fetch()` forgets the removals of models that the server no longer returns
- The foreign key of an entity set with `setReference()`, fetched or expanded is no longer a pending
  change, it is cleared when the reference is unset, and it is kept when the entity has no key
- An entity held by a navigation property is replaced, instead of overwritten, when the data or the
  foreign key belong to another entity. A reference kept by the application (`const c =
  order.Customer`) still is the same customer after the order changes to another one
- Creating an entity from its foreign key, with `getAttribute()` or the generated `$Customer()`, is no
  longer a pending change
- Setting a navigation property to `null` clears its foreign key, so the previous one is no longer
  saved and a required one is reported by `isValid()`
- Reading a `null` navigation property without referential constraints no longer modifies the model

## [0.143.0] - 2026-02-20

### Added

- Add custom region support to apigen schematic to preserve user code between regenerations

### Fixed

- Fix imports in apigen schematic

### Changed

- Remove inlineSources from tsconfig.lib.json

## [0.142.0] - 2025-12-23

### Fixed

- Fix remove collection model
- Fix Imports

### Changed

- Update Angular 21
- Tuning cache

### Removed

- remove jasmin

### Dependencies

- add jsdom

## [0.141.0] - 2025-10-29

### Added

- GeoProperties support
- Collection and Model support in config
- Models and Collections from api-config
- Navigation Properties support
- Models and Collections
- getter, setters, fetch, resource

### Fixed

- Fix: Metadata parser bug (Constructor incorrectly checks version of a metadata, #98)

### Changed

- ODataResponseJson
- ES2022 use declare (Model fields are 'declare', type-only field declarations)
- Types

## [0.140.1] - 2025-09-18

### Fixed

- Fix builder test (Missing type in test)
- Fix `ExpandOptions['select']`, `Transform['aggregate']`, `Transform['filter']` and some other TS type definitions
- Fix order of transform operations
