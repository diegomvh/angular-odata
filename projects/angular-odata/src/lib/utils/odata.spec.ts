import type { ODataCallableConfig } from '../types';

import { OData } from './odata';

const callable = (
  name: string,
  parameters?: ODataCallableConfig['parameters'],
  bound?: boolean,
): ODataCallableConfig => ({ name, parameters, ...(bound !== undefined ? { bound } : {}) });

const param = (type: string) => ({ name: '', type });

describe('OData', () => {
  describe('mergeCallableParameters', () => {
    it('should return an empty array for no callables', () => {
      expect(OData.mergeCallableParameters([])).toEqual([]);
    });

    it('should keep a single callable untouched', () => {
      const callables = [callable('GetPeople', { p: param('Edm.String') })];
      expect(OData.mergeCallableParameters(callables)).toEqual([
        { name: 'GetPeople', parameters: { p: param('Edm.String') } },
      ]);
    });

    it('should keep callables with a different name', () => {
      const merged = OData.mergeCallableParameters([
        callable('GetPeople', { p: param('Edm.String') }),
        callable('GetPlaces', { p: param('Edm.String') }),
      ]);
      expect(merged.length).toBe(2);
      expect(merged.map((c) => c.name)).toEqual(['GetPeople', 'GetPlaces']);
    });

    it('should merge callables with the same name and no binding parameter', () => {
      const merged = OData.mergeCallableParameters([
        callable('GetPeople', { p1: param('Edm.String') }),
        callable('GetPeople', { p2: param('Edm.Int32') }),
        callable('GetPeople', { p3: param('Edm.Boolean') }),
      ]);
      expect(merged.length).toBe(1);
      expect(merged[0].parameters).toEqual({
        p1: param('Edm.String'),
        p2: param('Edm.Int32'),
        p3: param('Edm.Boolean'),
      });
    });

    it('should not merge callables bound to a different entity', () => {
      const merged = OData.mergeCallableParameters([
        callable('GetPeople', { people: param('Test.Person') }, true),
        callable('GetPeople', { people: param('Test.Place') }, true),
      ]);
      expect(merged.length).toBe(2);
    });

    it('should merge callables bound to the same entity', () => {
      const merged = OData.mergeCallableParameters([
        callable(
          'GetPeople',
          {
            people: param('Test.Person'),
            p1: param('Edm.String'),
          },
          true,
        ),
        callable(
          'GetPeople',
          {
            source: param('Test.Person'),
            p2: param('Edm.Int32'),
          },
          true,
        ),
      ]);
      expect(merged.length).toBe(1);
      expect(merged[0].parameters).toEqual({
        people: param('Test.Person'),
        p1: param('Edm.String'),
        p2: param('Edm.Int32'),
      });
    });

    it('should treat a callable without parameters and one with parameters as mergeable', () => {
      const merged = OData.mergeCallableParameters([
        callable('GetPeople'),
        callable('GetPeople', { p: param('Edm.String') }),
      ]);
      expect(merged.length).toBe(1);
      expect(merged[0].parameters).toEqual({ p: param('Edm.String') });
    });

    it('should keep bound and unbound operations and collection bindings separate', () => {
      const merged = OData.mergeCallableParameters([
        callable('Echo', { person: param('Test.Person') }, true),
        callable('Echo', { people: { ...param('Test.Person'), collection: true } }, true),
        callable('Echo', { bindingParameter: param('Edm.String') }),
      ]);
      expect(merged).toHaveLength(3);
    });

    it('should let a later parameter override an earlier one', () => {
      const merged = OData.mergeCallableParameters([
        callable('GetPeople', { p: param('Edm.String') }),
        callable('GetPeople', { p: param('Edm.Int32') }),
      ]);
      expect(merged.length).toBe(1);
      expect(merged[0].parameters).toEqual({ p: param('Edm.Int32') });
    });
  });
});
