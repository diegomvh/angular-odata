import type { ODataCallableConfig } from '../types';
import { Objects } from './objects';

export const OData = {
  // Merge callables parameters
  mergeCallableParameters(callables: ODataCallableConfig[]): ODataCallableConfig[] {
    const binding = (c: ODataCallableConfig) =>
      c.bound ? Object.values(c.parameters ?? {})[0] : undefined;
    const areEqual = (a: ODataCallableConfig, b: ODataCallableConfig) => {
      const aBinding = binding(a);
      const bBinding = binding(b);
      return (
        a.name === b.name &&
        Boolean(a.bound) === Boolean(b.bound) &&
        Objects.equal(
          aBinding ? { type: aBinding.type, collection: Boolean(aBinding.collection) } : {},
          bBinding ? { type: bBinding.type, collection: Boolean(bBinding.collection) } : {},
        )
      );
    };
    return callables.reduce((acc: ODataCallableConfig[], config) => {
      if (acc.every((c) => !areEqual(c, config))) {
        config = callables
          .filter((c) => areEqual(c, config))
          .reduce((acc, c) => {
            const parameters = Object.fromEntries(
              Object.entries(c.parameters ?? {}).filter(([, p]) => p !== binding(c)),
            );
            return { ...acc, parameters: { ...acc.parameters, ...parameters } };
          }, config);
        return [...acc, config];
      }
      return acc;
    }, [] as ODataCallableConfig[]);
  },
};
