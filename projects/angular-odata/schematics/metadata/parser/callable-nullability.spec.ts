import { describe, expect, it } from 'vitest';
import * as ts from 'typescript';
import { ODataMetadataParser } from './index';
import { Package } from '../../apigen/angular/package';

const parameters = `
  <Parameter Name="omitted" Type="Edm.String"/>
  <Parameter Name="explicit" Type="Edm.String" Nullable="true"/>
  <Parameter Name="strict" Type="Edm.String" Nullable="false"/>
  <Parameter Name="items" Type="Collection(Edm.String)" Nullable="true"/>
  <Parameter Name="complexItems" Type="Collection(Test.First)"/>
  <Parameter Name="strictItems" Type="Collection(Test.First)" Nullable="false"/>
  <Parameter Name="optional" Type="Edm.String" Nullable="false">
    <Annotation Term="Org.OData.Core.V1.OptionalParameter"/>
  </Parameter>
  <Parameter Name="optionalNullable" Type="Edm.String" Nullable="true">
    <Annotation Term="Org.OData.Core.V1.OptionalParameter"/>
  </Parameter>`;

const xml = `<Edmx xmlns="http://docs.oasis-open.org/odata/ns/edmx" Version="4.0">
  <DataServices>
    <Schema xmlns="http://docs.oasis-open.org/odata/ns/edm" Namespace="Test">
      <EntityType Name="First"/>
      <EntityType Name="Second"/>
      <Action Name="Shared" IsBound="true">
        <Parameter Name="binding" Type="Test.First"/>
        <Parameter Name="value" Type="Edm.String" Nullable="true"/>
      </Action>
      <Action Name="Shared" IsBound="true">
        <Parameter Name="binding" Type="Test.Second"/>
        <Parameter Name="value" Type="Edm.String" Nullable="false"/>
      </Action>
      <Action Name="Global">${parameters}</Action>
      <Function Name="Lookup">${parameters}<ReturnType Type="Edm.String"/></Function>
      <Function Name="ComplexChoice">
        <Parameter Name="value" Type="Test.First" Nullable="false"/>
        <ReturnType Type="Edm.String"/>
      </Function>
      <Function Name="ComplexChoice">
        <Parameter Name="value" Type="Test.Second" Nullable="false"/>
        <ReturnType Type="Edm.String"/>
      </Function>
      <Function Name="Flexible">
        <Parameter Name="first" Type="Edm.String" Nullable="false"/>
        <ReturnType Type="Edm.String"/>
      </Function>
      <Function Name="Flexible">
        <Parameter Name="second" Type="Edm.Int32" Nullable="false"/>
        <ReturnType Type="Edm.String"/>
      </Function>
      <Function Name="Choices" IsBound="true">
        <Parameter Name="binding" Type="Collection(Test.First)"/>
        <Parameter Name="value" Type="Edm.String" Nullable="true"/>
        <Parameter Name="other" Type="Edm.Int32" Nullable="false"/>
        <ReturnType Type="Edm.String"/>
      </Function>
      <Function Name="Choices" IsBound="true">
        <Parameter Name="binding" Type="Collection(Test.First)"/>
        <Parameter Name="value" Type="Edm.Int32" Nullable="false"/>
        <Parameter Name="other" Type="Edm.String" Nullable="true"/>
        <ReturnType Type="Edm.String"/>
      </Function>
      <EntityContainer Name="Container">
        <ActionImport Name="Global" Action="Test.Global"/>
        <FunctionImport Name="Lookup" Function="Test.Lookup"/>
        <FunctionImport Name="ComplexChoice" Function="Test.ComplexChoice"/>
      </EntityContainer>
    </Schema>
    <Schema xmlns="http://docs.oasis-open.org/odata/ns/edm" Namespace="Other">
      <Action Name="Shared" IsBound="true">
        <Parameter Name="binding" Type="Test.First"/>
        <Parameter Name="value" Type="Edm.String" Nullable="false"/>
      </Action>
    </Schema>
  </DataServices>
</Edmx>`;

function packageFor(nullableByDefault?: boolean) {
  return new Package(
    {
      name: 'Test',
      metadata: '',
      project: '',
      path: '',
      models: true,
      barrel: true,
      staticMetadata: true,
      ...(nullableByDefault === undefined ? {} : { nullableByDefault }),
    },
    new ODataMetadataParser(xml).metadata(),
  );
}

function typeErrors(source: string): string[] {
  const file = '/callable-test.ts';
  const options: ts.CompilerOptions = {
    strict: true,
    noEmit: true,
    skipLibCheck: true,
    types: [],
    target: ts.ScriptTarget.ES2020,
  };
  const host = ts.createCompilerHost(options);
  const readFile = host.readFile.bind(host);
  const fileExists = host.fileExists.bind(host);
  host.readFile = (name) => (name === file ? source : readFile(name));
  host.fileExists = (name) => name === file || fileExists(name);
  const program = ts.createProgram([file], options, host);
  return ts.getPreEmitDiagnostics(program).map((d) => {
    const position =
      d.file && d.start !== undefined ? d.file.getLineAndCharacterOfPosition(d.start) : undefined;
    return `${position ? position.line + 1 : ''}: ${ts.flattenDiagnosticMessageText(d.messageText, '\n')}`;
  });
}

describe('callable parameter nullability', () => {
  it('should honor facets independently of optionality in legacy and opt-in modes', () => {
    const enabled = packageFor(true).actions.find((c) => c.name() === 'Global')!;
    for (const setting of [undefined, false]) {
      const pkg = packageFor(setting);
      for (const callable of [
        pkg.actions.find((c) => c.name() === 'Global')!,
        pkg.functions.find((c) => c.name() === 'Lookup')!,
      ]) {
        const legacy =
          'omitted: string, explicit: string, strict: string, items: string[], complexItems: First[], strictItems: First[], optional?: string, optionalNullable?: string';
        expect(callable.resourceFunction([])).toContain(`{${legacy}}`);
        expect(callable.callableFunction([])).toContain(legacy);
        expect(callable.callableMethod([])).toContain(`{${legacy}}`);
      }
      const bound = pkg.actions.find(
        (c) => c.fullName() === 'Test.Shared' && c.bindingParameter()?.Type === 'Test.First',
      )!;
      expect(bound.resourceFunction([])).toContain('{value: string}');
      expect(bound.callableFunction([])).toContain('value: string');
      expect(bound.callableMethod([])).toContain('value: string');
      const choices = pkg.functions.find((c) => c.name() === 'Choices')!;
      expect(choices.resourceFunction([])).toContain('<{value: string, other: number}, string>');
      expect(choices.callableFunction([])).toContain(
        'callChoices(value: string, other: number, options?:',
      );
    }
    expect(enabled.callableFunction([])).toContain(
      'omitted: string | null, explicit: string | null, strict: string, items: (string | null)[], complexItems: (First | null)[], strictItems: First[], optional?: string, optionalNullable?: string | null',
    );
    expect(enabled.callableMethod([])).toContain(
      '{omitted: string | null, explicit: string | null, strict: string, items: (string | null)[], complexItems: (First | null)[], strictItems: First[], optional?: string, optionalNullable?: string | null}',
    );
  });

  it('should isolate bindings and type-check generated methods and overloads', () => {
    const pkg = packageFor(true);
    const first = pkg.actions.find(
      (c) => c.fullName() === 'Test.Shared' && c.bindingParameter()?.Type === 'Test.First',
    )!;
    const second = pkg.actions.find((c) => c.bindingParameter()?.Type === 'Test.Second')!;
    const global = pkg.actions.find((c) => c.name() === 'Global')!;
    const lookup = pkg.functions.find((c) => c.name() === 'Lookup')!;
    const choices = pkg.functions.find((c) => c.name() === 'Choices')!;
    const flexible = pkg.functions.find((c) => c.name() === 'Flexible')!;
    expect(first.resourceFunction([])).toContain('{value: string | null}');
    expect(second.resourceFunction([])).toContain('{value: string}');
    // Same-named operations on one binding share a generated method, so they must not duplicate it.
    expect(
      pkg.actions.filter(
        (c) => c.name() === 'Shared' && c.bindingParameter()?.Type === 'Test.First',
      ),
    ).toHaveLength(1);
    expect(pkg.services.find((s) => s.name() === 'ContainerService')!.importTypes()).toEqual(
      expect.arrayContaining(['Test.First', 'Test.Second']),
    );
    expect(choices.resourceFunction([])).toContain(
      '{value: string | null, other: number} | {value: number, other: string | null}',
    );

    const source = `
      type First = { id: number }; type Second = { id: number };
      type EntityKey<T> = number;
      type ODataOptions = {}; type ODataFunctionOptions<T> = {}; type ODataActionOptions<T> = {};
      type Observable<T> = { value: T };
      class Resource<P, R> { call(params: P): void {} }
      class Base {
        api = {
          action: <P, R>(name: string) => new Resource<P, R>(),
          function: <P, R>(name: string) => new Resource<P, R>()
        };
        entity(key: number) { return this.api; }
        entities() { return this.api; }
        callAction<P, R>(params: P | null, resource: Resource<P, R>, response: string, options?: unknown): any;
        callAction<P, R>(name: string, params: P | null, response: string, options?: unknown): any;
        callAction<P, R>(first: P | null | string, second: Resource<P, R> | P | null, response: string, options?: unknown): any {}
        callFunction<P, R>(params: P | null, resource: Resource<P, R>, response: string, options?: unknown): any;
        callFunction<P, R>(name: string, params: P | null, response: string, options?: unknown): any;
        callFunction<P, R>(first: P | null | string, second: Resource<P, R> | P | null, response: string, options?: unknown): any {}
      }
      class FirstService extends Base { ${first.resourceFunction([])} ${first.callableFunction([])} }
      class SecondService extends Base { ${second.resourceFunction([])} ${second.callableFunction([])} }
      class ContainerService extends Base {
        ${global.resourceFunction([])} ${global.callableFunction([])}
        ${lookup.resourceFunction([])} ${lookup.callableFunction([])}
        ${flexible.resourceFunction([])} ${flexible.callableFunction([])}
      }
      ${[undefined, false]
        .map((setting, index) => {
          const legacy = packageFor(setting).actions.find((c) => c.name() === 'Global')!;
          return `class LegacyService${index} extends Base {
            ${legacy.resourceFunction([])} ${legacy.callableFunction([])}
          }
          class LegacyModel${index} extends Base {
            ${legacy.callableMethod([])}
          }`;
        })
        .join('\n')}
      class CollectionService extends Base { ${choices.resourceFunction([])} ${choices.callableFunction([])} }
      class GeneratedModel extends Base {
        ${global.callableMethod([])}
        ${lookup.callableMethod([])}
        ${choices.callableMethod([])}
      }
      class FirstModel extends Base { ${first.callableMethod([])} }
      class SecondModel extends Base { ${second.callableMethod([])} }
      const first = new FirstService(), second = new SecondService(), container = new ContainerService();
      const collection = new CollectionService(), model = new GeneratedModel();
      const legacy = new LegacyService0(), legacyFalse = new LegacyService1();
      new FirstModel().shared(null);
      // @ts-expect-error the other bound model is non-nullable
      new SecondModel().shared(null);
      legacy.callGlobal('x', 'x', 'x', [], [], []);
      legacyFalse.callGlobal('x', 'x', 'x', [], [], []);
      // @ts-expect-error omitted nullable facet remains non-nullable in legacy mode
      legacy.callGlobal(null, 'x', 'x', [], [], []);
      // @ts-expect-error explicit true remains non-nullable with the option omitted
      legacy.callGlobal('x', null, 'x', [], [], []);
      // @ts-expect-error explicit true remains non-nullable with the option false
      legacyFalse.callGlobal('x', null, 'x', [], [], []);
      // @ts-expect-error optional explicit true also remains non-nullable
      new LegacyModel0().global('x', 'x', 'x', [], [], [], undefined, null);
      // @ts-expect-error the legacy resource rejects null for explicit true
      legacyFalse.global().call({omitted: 'x', explicit: null, strict: 'x', items: [], complexItems: [], strictItems: []});
      first.callShared(1, null);
      // @ts-expect-error non-nullable parameter on the other binding
      second.callShared(1, null);
      container.callGlobal(null, null, 'x', [null], [null, {id: 1}], []);
      container.callGlobal(null, null, 'x', [], [], [], undefined, null);
      container.callLookup(null, null, 'x', [], [], []);
      // @ts-expect-error functions also reject null for explicitly non-nullable parameters
      container.callLookup(null, null, null, [], [], []);
      model.global(null, null, 'x', [], [], []);
      model.lookup(null, null, 'x', [], [], []);
      container.callFlexible();
      container.callFlexible('x');
      container.callFlexible(undefined, 1);
      // @ts-expect-error parameters absent from each overload cannot be combined
      container.callFlexible('x', 1);
      // @ts-expect-error required nullable is not optional
      container.callGlobal();
      // @ts-expect-error explicit false rejects null
      container.callGlobal(null, null, null, [], [], []);
      // @ts-expect-error collection itself is not nullable
      container.callGlobal(null, null, 'x', null, [], []);
      // @ts-expect-error non-nullable collection elements reject null
      container.callGlobal(null, null, 'x', [], [], [null]);
      // @ts-expect-error optional non-nullable rejects null
      container.callGlobal(null, null, 'x', [], [], [], null);
      container.global().call({omitted: null, explicit: null, strict: 'x', items: [], complexItems: [null], strictItems: []});
      // @ts-expect-error resource still requires the nullable parameter
      container.global().call({explicit: null, strict: 'x', items: [], complexItems: [], strictItems: []});
      collection.callChoices(null, 1);
      collection.callChoices(1, null);
      model.choices(null, 1);
      model.choices(1, null);
      // @ts-expect-error overloads do not allow mixing variants
      collection.callChoices(null, null);
      // @ts-expect-error overload object types preserve correlations
      collection.choices().call({value: null, other: null});
    `;
    expect(typeErrors(source)).toEqual([]);
  });
});
