import { ODataApi } from '../api';
import { ODataMetadata } from './metadata';
import { ODataMetadataParser } from './parser';

const edm = 'http://docs.oasis-open.org/odata/ns/edm';
const edmx = 'http://docs.oasis-open.org/odata/ns/edmx';

function metadataXml(prefix: string, edmPrefix: string): string {
  const x = prefix ? `${prefix}:` : '';
  const e = edmPrefix ? `${edmPrefix}:` : '';
  return `<${x}Edmx xmlns${prefix ? `:${prefix}` : ''}="${edmx}" Version="4.0">
    <${x}Reference Uri="core.xml"><${x}Include Namespace="Org.OData.Core.V1" Alias="Core"/></${x}Reference>
    <${x}DataServices>
      <${e}Schema xmlns${edmPrefix ? `:${edmPrefix}` : ''}="${edm}" Namespace="Test" Alias="T">
        <${e}TypeDefinition Name="Label" UnderlyingType="Edm.String" MaxLength="12" Unicode="false"/>
        <${e}TypeDefinition Name="Date" UnderlyingType="Edm.Date"/>
        <${e}TypeDefinition Name="Amount" UnderlyingType="Edm.Decimal" Precision="9" Scale="2"/>
        <${e}TypeDefinition Name="VariableAmount" UnderlyingType="Edm.Decimal" Scale="variable"/>
        <${e}EntityType Name="Person">
          <${e}Key><${e}PropertyRef Name="Id"/></${e}Key>
          <${e}Property Name="Id" Type="Edm.Int32" Nullable="false"/>
          <${e}Property Name="Name" Type="T.Label"/>
          <${e}Property Name="ShortName" Type="Test.Label" MaxLength="4"/>
          <${e}Property Name="Birthday" Type="Test.Date"/>
          <${e}Property Name="Balance" Type="Test.Amount"/>
          <${e}Property Name="Dates" Type="Collection(T.Date)"/>
          <fake:Property xmlns:fake="urn:not-edm" Name="Ignored" Type="Edm.String"/>
        </${e}EntityType>
        <${e}Function Name="LabelFor" IsBound="true">
          <${e}Parameter Name="person" Type="Test.Person"/>
          <${e}Parameter Name="bindingParameter" Type="T.Label"/>
          <${e}ReturnType Type="Test.Label"/>
        </${e}Function>
      </${e}Schema>
    </${x}DataServices>
  </${x}Edmx>`;
}

describe('ODataMetadataParser', () => {
  for (const [prefix, edmPrefix] of [
    ['mx', 'm'],
    ['', ''],
    ['edmx', ''],
  ]) {
    it(`should resolve namespaces with EDMX prefix "${prefix}" and EDM prefix "${edmPrefix}"`, () => {
      const metadata = new ODataMetadataParser(metadataXml(prefix, edmPrefix)).metadata();
      expect(metadata.References[0].Include?.[0].Alias).toBe('Core');
      expect(metadata.Schemas[0].EntityType?.[0].Key?.PropertyRef?.[0].Name).toBe('Id');
      const config = metadata.toConfig({ serviceRootUrl: 'https://example.test/' });
      expect(config.schemas?.[0].entities?.[0].fields?.['Ignored']).toBeUndefined();
      expect(config.schemas?.[0].typeDefinitions?.[0]).toMatchObject({
        name: 'Label',
        underlyingType: 'Edm.String',
        maxLength: 12,
        unicode: false,
      });
      expect(metadata.Schemas[0].Function?.[0].bindingParameter()?.Name).toBe('person');
      expect(config.schemas?.[0].typeDefinitions?.[3].scale).toBe('variable');
      expect(ODataMetadata.fromJson(metadata.toJson()).toJson()).toEqual(metadata.toJson());
    });
  }

  it('should use underlying primitive parsers and inherited field facets', () => {
    const config = new ODataMetadataParser(metadataXml('mx', 'm')).metadata().toConfig({
      serviceRootUrl: 'https://example.test/',
    });
    const api = new ODataApi(config);
    api.configure();
    expect(api.parserForType('T.Label')).toBe(api.parserForType('Edm.String'));
    expect(api.parserForType('Test.Date')).toBe(api.parserForType('Edm.Date'));
    const person = api.findStructuredType<{
      Birthday: Date;
      Dates: Date[];
      Name: string;
      ShortName: string;
      Balance: number;
    }>('Test.Person')!;
    const birthday = new Date('2000-01-02T00:00:00.000Z');
    const value = person.deserialize({ Birthday: '2000-01-02', Dates: ['2000-01-02'] });
    expect(value.Birthday).toEqual(birthday);
    expect(value.Dates).toEqual([birthday]);
    expect(person.serialize(value)).toMatchObject({
      Birthday: '2000-01-02',
      Dates: ['2000-01-02'],
    });
    expect(person.field('Name')?.maxLength).toBe(12);
    expect(person.field('Name')?.validate('this label is too long', { method: 'create' })).toEqual([
      'maxlength',
    ]);
    expect(person.field('ShortName')?.maxLength).toBe(4);
    expect(person.field('Balance')).toMatchObject({ precision: 9, scale: 2 });
    expect(person.field('Balance')?.serialize(12.3, { ieee754Compatible: true })).toBe('12.30');
    const callable = api.findCallable('Test.LabelFor', 'Test.Person')!;
    expect(callable.binding()?.name).toBe('person');
    expect(callable.serialize({ person: {}, bindingParameter: 'hello' })).toEqual({
      bindingParameter: 'hello',
    });
    expect(callable.encode({ person: {}, bindingParameter: 'hello' })).toEqual({
      bindingParameter: 'hello',
    });
  });

  it('should reject a root in a different namespace', () => {
    expect(() => new ODataMetadataParser('<Edmx xmlns="urn:other" Version="4.0"/>')).toThrow(
      'Metadata root must be EDMX Edmx',
    );
  });

  it('should fail explicitly when a type definition has no supported primitive parser', () => {
    const api = new ODataApi({
      serviceRootUrl: 'https://example.test/',
      schemas: [
        {
          namespace: 'Test',
          typeDefinitions: [{ name: 'Invalid', underlyingType: 'Test.Invalid' }],
        },
      ],
    });
    expect(() => api.parserForType('Test.Invalid')).toThrow('No EDM parser');
  });
});
