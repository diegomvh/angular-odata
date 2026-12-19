import { TestBed } from '@angular/core/testing';
import {
  TripPinConfig,
  Person,
  TRIPPIN_NAMESPACE,
  PersonGender,
  Flight,
  FlagEnums,
  CUSTOM_NAMESPACE,
  CustomConfig,
} from '../../trippin.config';
import { ODataClient } from '../../client';
import { provideODataClient } from '../../module';
import { ODataEnumTypeParser } from './enum-type';
import { ODataStructuredTypeParser, ODataStructuredTypeFieldParser } from './structured-type';
import { ODataApi } from '../../api';
import { ODataStructuredType } from '..';
import { Parser } from '../../types';
import { provideZonelessChangeDetection } from '@angular/core';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { ODataRequest } from '../../resources';
import { raw } from '../../resources/query';
import { of } from 'rxjs';

describe('ODataClient', () => {
  let client: ODataClient;
  let api: ODataApi;
  enum Color {
    Red = 1,
    Yellow,
    Orange,
    Green,
    Black,
  }
  enum Permission {
    None = 0,
    Read = 1,
    Write = 2,
    Execute = 4,
  }

  beforeEach(async () => {
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        provideODataClient({ config: [TripPinConfig, CustomConfig] }),
        provideHttpClient(),
        provideHttpClientTesting(),
      ],
    });

    client = TestBed.inject<ODataClient>(ODataClient);
    api = new ODataApi({
      serviceRootUrl: 'http://parser.testing.foo',
      options: {
        stringAsEnum: true,
      },
      schemas: [
        {
          namespace: 'ParserTesting',
          enums: [
            {
              name: 'Color',
              members: Color,
              fields: {
                Red: { name: 'Red', value: Color.Red },
                Yellow: { name: 'Yellow', value: Color.Yellow },
                Orange: { name: 'Orange', value: Color.Orange },
                Green: { name: 'Green', value: Color.Green },
                Black: { name: 'Black', value: Color.Black },
              },
            },
            {
              name: 'Permission',
              flags: true,
              members: Permission,
              fields: {
                None: { name: 'None', value: Permission.None },
                Read: { name: 'Read', value: Permission.Read },
                Write: { name: 'Write', value: Permission.Write },
                Execute: { name: 'Execute', value: Permission.Execute },
              },
            },
          ],
          entities: [
            {
              name: 'EnumCollections',
              fields: {
                color: { type: 'ParserTesting.Color' },
                colors: { type: 'ParserTesting.Color', collection: true },
                permission: { type: 'ParserTesting.Permission' },
                permissions: { type: 'ParserTesting.Permission', collection: true },
              },
            },
            {
              name: 'Entity',
              fields: {
                // Null values are represented as the JSON literal null.
                null: { type: 'Edm.String', nullable: true },
                // Values of type Edm.Boolean are represented as the JSON literals true and false
                true: { type: 'Edm.Boolean' }, //The binary-valued logic
                false: { type: 'Edm.Boolean' },
                // Values of types Edm.Byte, Edm.SByte, Edm.Int16, Edm.Int32, Edm.Int64, Edm.Single, Edm.Double, and Edm.Decimal are represented as JSON numbers, except for NaN, INF, and –INF which are represented as strings.
                byte: { type: 'Edm.Byte' }, //The unsigned 8-bit integer
                sbyte: { type: 'Edm.SByte' }, //The signed 8-bit integer
                int16: { type: 'Edm.Int16' },
                int32: { type: 'Edm.Int32' },
                int64: { type: 'Edm.Int64' },
                single: { type: 'Edm.Single' },
                double: { type: 'Edm.Double' }, //The IEEE 754 binary64 floating-point number with 15 - 17 decimal digits
                decimal: { type: 'Edm.Decimal' }, //The numeric values with fixed precision and scale
                // Values of type Edm.String are represented as JSON strings, using the JSON string escaping rules.
                string: { type: 'Edm.String' },
                // Values of type Edm.Binary, Edm.Date, Edm.DateTimeOffset, Edm.Duration,  Edm.Guid, and Edm.TimeOfDay as well as enumeration values are represented as JSON strings whose content satisfies the rules binaryValue, dateValue, dateTimeOffsetValue, durationValue, guidValue, timeOfDayValue, and enumValue
                binary: { type: 'Edm.Binary' },
                date: { type: 'Edm.Date' }, //The date without a time-zone offset
                dates: { type: 'Edm.Date', collection: true }, //The date without a time-zone offset
                dateTimeOffset: { type: 'Edm.DateTimeOffset' },
                dateTimeOffsets: {
                  type: 'Edm.DateTimeOffset',
                  collection: true,
                },
                duration: { type: 'Edm.Duration' },
                timeOfDay: { type: 'Edm.TimeOfDay' }, //The clock time 00:00 - 23:59:59.999999999999
                guid: { type: 'Edm.Guid' },
                enumeration: { type: 'ParserTesting.Color' },
              },
            },
            {
              name: 'Complex',
              fields: {
                Number: { type: 'Edm.Int32', nullable: false },
                String: { type: 'Edm.String' },
                Color: { type: 'ParserTesting.Color' },
              },
            },
            {
              name: 'Testing',
              fields: {
                ID: {
                  type: 'Edm.Int32',
                  key: true,
                  referenced: 'ID',
                  nullable: false,
                },
                Value: { type: 'Edm.String' },
              },
            },
          ],
          callables: [
            {
              name: 'TestingAction',
              bound: true,
              composable: false,
              parameters: {
                entity: { name: 'entity', type: 'ParserTesting.Testing' },
                Notes: { name: 'Notes', type: 'Edm.String' },
                ColorParam: { name: 'ColorParam', type: 'ParserTesting.Color' },
                ColorsParam: {
                  name: 'ColorsParam',
                  type: 'ParserTesting.Color',
                  collection: true,
                },
                Complexes: { name: 'Complexes', type: 'ParserTesting.Complex', collection: true },
              },
              return: { type: 'ParserTesting.Testing' },
            },
          ],
        },
      ],
    });
    await api.initialize((request: ODataRequest<any>) => of(null));
  });

  /*
  it('should return parser for type', () => {
    const parser = client.parserForType(`Edm.String`);
    expect(parser.serialize("O'Reilly")).toEqual("O''Reilly");
  });
  */

  it('should return parser for type', () => {
    const parser = client.parserForType(`${TRIPPIN_NAMESPACE}.Person`);
    expect(parser instanceof ODataStructuredTypeParser).toBeTruthy();
  });

  it('should return parser from config', () => {
    const schema = client.structuredTypeForType<Person>(`${TRIPPIN_NAMESPACE}.Person`);
    expect(schema !== null).toBeTruthy();
    const parser = (schema as ODataStructuredType<Person>).parser;
    expect(parser instanceof ODataStructuredTypeParser).toBeTruthy();
  });

  it('should serialize enum', () => {
    const schema = client.structuredTypeForType<Person>(`${TRIPPIN_NAMESPACE}.Person`);
    expect(schema !== null).toBeTruthy();
    const field = (schema as ODataStructuredType<Person>).field('Gender');
    expect(field !== undefined).toBeTruthy();
    expect(
      (field as ODataStructuredTypeFieldParser<any>).serialize(
        PersonGender.Female,
        (schema as ODataStructuredType<Person>).api.options,
      ),
    ).toEqual('Female');
  });

  it('should deserialize enum', () => {
    const schema = client.structuredTypeForType<Person>(`${TRIPPIN_NAMESPACE}.Person`);
    const field = schema.field('Gender') as ODataStructuredTypeFieldParser<PersonGender>;
    expect(field !== undefined).toBeTruthy();
    expect(field.deserialize('Female', schema.api.options)).toEqual(PersonGender.Female);
  });

  it('should validate scalar enum values when strict enum parsing is enabled', () => {
    const parser = api.parserForType<Color>('ParserTesting.Color') as ODataEnumTypeParser<Color>;
    const options = { ...api.options, strictEnums: true };

    expect(parser.deserialize('Yellow', options)).toEqual(Color.Yellow);
    expect(parser.serialize(Color.Yellow, options)).toEqual('Yellow');
    expect(parser.encode(Color.Yellow, options)).toEqual(raw(`'Yellow'`));
    expect(
      parser.serialize(Color.Yellow, { strictEnums: true, stringAsEnum: false }),
    ).toEqual(`ParserTesting.Color'Yellow'`);
    expect(() => parser.deserialize('Unknown', options)).toThrow(/ParserTesting\.Color/);
    expect(() => parser.serialize(99 as Color, options)).toThrow(/ParserTesting\.Color/);
    expect(() => parser.encode(99 as Color, options)).toThrow(/ParserTesting\.Color/);
    expect(parser.deserialize('Unknown')).toBeUndefined();
    expect(parser.serialize('Unknown' as unknown as Color)).toEqual('Unknown');
  });

  it('should serialize flags', () => {
    const parser = client.parserForType(`${CUSTOM_NAMESPACE}.FlagEnums`) as ODataEnumTypeParser<FlagEnums>;
    expect(parser !== undefined).toBeTruthy();
    expect(parser.serialize(<FlagEnums>3)).toEqual('Flag1,Flag2');
    expect(parser.serialize(<FlagEnums>0)).toEqual('0');
    expect(parser.serialize(FlagEnums.Flag1 | FlagEnums.Flag4)).toEqual('Flag1,Flag4');
  });

  it('should deserialize flags', () => {
    const parser = client.parserForType(`${CUSTOM_NAMESPACE}.FlagEnums`) as ODataEnumTypeParser<FlagEnums>;
    expect(parser !== undefined).toBeTruthy();
    expect(parser.deserialize('Flag4')).toEqual(FlagEnums.Flag4);
    expect(parser.deserialize('0')).toEqual(<FlagEnums>0);
  });

  it('should validate flag enum values when strict enum parsing is enabled', () => {
    const parser = client.parserForType<FlagEnums>(
      `${CUSTOM_NAMESPACE}.FlagEnums`,
    ) as ODataEnumTypeParser<FlagEnums>;
    const options = { strictEnums: true, stringAsEnum: true };

    expect(parser.deserialize('Flag1,Flag4', options)).toEqual(FlagEnums.Flag1 | FlagEnums.Flag4);
    expect(parser.deserialize('0', options)).toEqual(0);
    expect(parser.serialize(FlagEnums.Flag1 | FlagEnums.Flag4, options)).toEqual('Flag1,Flag4');
    expect(() => parser.deserialize('Flag1,Unknown', options)).toThrow(/FlagEnums/);
    expect(() => parser.serialize(9 as FlagEnums, options)).toThrow(/FlagEnums/);
  });

  it('should pack flags', () => {
    const parser = client.parserForType(`${CUSTOM_NAMESPACE}.FlagEnums`) as ODataEnumTypeParser<FlagEnums>;
    expect(parser !== undefined).toBeTruthy();
    expect(parser.unpack(FlagEnums.Flag1 | FlagEnums.Flag2)).toEqual([
      FlagEnums.Flag1,
      FlagEnums.Flag2,
    ]);
    expect(parser.pack([FlagEnums.Flag1, FlagEnums.Flag2])).toEqual(
      FlagEnums.Flag1 | FlagEnums.Flag2,
    );
  });

  it('should validate entity', () => {
    const schema = client.structuredTypeForType<Person>(
      `${TRIPPIN_NAMESPACE}.Person`,
    ) as ODataStructuredType<Person>;
    expect(
      schema.parser.validate({
        Gender: 4,
      } as any, { method: 'create' }),
    ).toEqual({
      UserName: ['required'],
      FirstName: ['required'],
      LastName: ['required'],
      Gender: ['mismatch']
    });
  });

  it('should validate entity inheritance', () => {
    const schema = client.structuredTypeForType<Flight>(
      `${TRIPPIN_NAMESPACE}.Flight`,
    ) as ODataStructuredType<Flight>;
    expect(
      schema.parser.validate({
        ConfirmationCode: '0',
        FlightNumber: '0',
      }, { method: 'create' }),
    ).toEqual({
      PlanItemId: ['required'],
    });
  });

  it('should validate entity with collection', () => {
    const schema = client.structuredTypeForType<Person>(
      `${TRIPPIN_NAMESPACE}.Person`,
    ) as ODataStructuredType<Person>;
    expect(
      schema.parser.validate(
        {
          FirstName: 'FirstName',
          LastName: 'LastName',
          Emails: ['some@email.com', 'other@email.com'],
          Friends: [
            { FirstName: 'FirstName' } as Person,
            { FirstName: 'FirstName', LastName: 'LastName' },
          ],
          Trips: [],
          Gender: PersonGender.Male,
        },
        { method: 'create', navigation: true },
      ),
    ).toEqual({
      UserName: ['required'],
      Friends: [{ UserName: ['required'], LastName: ['required'] }, { UserName: ['required'] }],
    });
  });

  it('should validate valid entity on create', () => {
    const schema = client.structuredTypeForType<Person>(
      `${TRIPPIN_NAMESPACE}.Person`,
    ) as ODataStructuredType<Person>;
    expect(
      schema.parser.validate(
        <Person>{
          FirstName: 'FirstName',
          LastName: 'LastName',
          UserName: 'UserName',
          Emails: [],
          Gender: PersonGender.Male,
        },
        { method: 'create' },
      ),
    ).toBeUndefined();
  });

  it('should validate invalid entity on create', () => {
    const schema = client.structuredTypeForType<Person>(
      `${TRIPPIN_NAMESPACE}.Person`,
    ) as ODataStructuredType<Person>;
    expect(
      schema.parser.validate(
        {
          FirstName: 'FirstName',
          LastName: 'LastName',
        },
        { method: 'create' },
      ),
    ).toEqual({ UserName: ['required'] });
  });

  it('should validate entity on update', () => {
    const schema = client.structuredTypeForType<Person>(
      `${TRIPPIN_NAMESPACE}.Person`,
    ) as ODataStructuredType<Person>;
    expect(
      schema.parser.validate({
        FirstName: 'FirstName',
        LastName: 'LastName',
        UserName: 'UserName',
        Gender: PersonGender.Male,
      }, { method: 'update' }),
    ).toBeUndefined();
  });

  it('should validate entity on patch', () => {
    const schema = client.structuredTypeForType<Person>(
      `${TRIPPIN_NAMESPACE}.Person`,
    ) as ODataStructuredType<Person>;
    expect(
      schema.parser.validate(
        <Person>{
          FirstName: 'FirstName',
          Gender: PersonGender.Male,
        },
        { method: 'modify' },
      ),
    ).toBeUndefined();
  });

  it('should serialize entity', () => {
    const schema = client.structuredTypeForType<Person>(
      `${TRIPPIN_NAMESPACE}.Person`,
    ) as ODataStructuredType<Person>;
    const parser = client.parserForType<Person>(
      `${TRIPPIN_NAMESPACE}.PersonGender`,
    ) as ODataEnumTypeParser<Person>;
    // Change parser settings
    expect(
      schema.parser.serialize(
        <Person>{
          FirstName: 'Name',
          LastName: 'Name',
          UserName: 'name',
          Emails: [],
          Gender: PersonGender.Male,
        },
        { stringAsEnum: false },
      ),
    ).toEqual({
      FirstName: 'Name',
      LastName: 'Name',
      UserName: 'name',
      Emails: [],
      Gender: `${TRIPPIN_NAMESPACE}.PersonGender'Male'`,
    });
  });

  it('should deserialize/serialize primitive values', () => {
    const primitives = {
      null: null,
      true: true,
      false: false,
      byte: -128,
      sbyte: -128,
      int16: -128,
      int32: -128,
      int64: -128,
      single: 'INF',
      double: 3.1415926535897931,
      decimal: 34.95,
      string: 'Say "Hello",\nthen go',
      binary: 'T0RhdGE=',
      date: '2012-12-03',
      dates: ['2012-12-03'],
      timeOfDay: '07:59:59.999',
      dateTimeOffset: '2012-12-03T07:16:23.000Z',
      dateTimeOffsets: ['2012-12-03T07:16:23.000Z'],
      duration: 'P2Y1M1W12DT23H59M59.999999999999S',
      guid: '01234567-89ab-cdef-0123-456789abcdef',
      enumeration: 'Yellow',
      point: { type: 'point', coordinates: [142.1, 64.1] },
    };
    const parser = api.parserForType<any>('ParserTesting.Entity') as Parser<any>;
    const result = parser.deserialize(primitives, api.options);
    expect(parser.serialize(result, api.options)).toEqual(primitives);
  });

  it('should deserialize collection of enums', () => {
    const parser = api.parserForType<any>('ParserTesting.EnumCollections') as Parser<any>;
    expect(
      parser.deserialize(
        {
          color: 'Yellow',
          colors: ['Red', 'Green', 'Black'],
          permission: 'Read,Write',
          permissions: ['Read', 'Read,Execute', 'None'],
        },
        api.options,
      ),
    ).toEqual({
      color: Color.Yellow,
      colors: [Color.Red, Color.Green, Color.Black],
      permission: Permission.Read | Permission.Write,
      permissions: [Permission.Read, Permission.Read | Permission.Execute, Permission.None],
    });
  });

  it('should validate enum collections and preserve nullable and omitted fields', () => {
    const parser = api.parserForType<any>('ParserTesting.EnumCollections') as Parser<any>;
    const options = { ...api.options, strictEnums: true };

    expect(parser.deserialize({ color: null }, options)).toEqual({ color: null });
    expect(parser.serialize({ color: null }, options)).toEqual({ color: null });
    expect(parser.serialize({}, options)).toEqual({});
    expect(() => parser.deserialize({ colors: ['Red', 'Unknown'] }, options)).toThrow(
      /ParserTesting\.Color/,
    );
    expect(() =>
      parser.serialize({ colors: [Color.Red, 99 as Color] }, options),
    ).toThrow(/ParserTesting\.Color/);

    const field = api
      .findStructuredType<any>('ParserTesting.EnumCollections')!
      .field('colors') as ODataStructuredTypeFieldParser<any>;
    expect(field.encode([Color.Red], options)).toEqual([raw(`'Red'`)]);
    expect(() => field.encode([Color.Red, 99 as Color], options)).toThrow(/ParserTesting\.Color/);
  });

  it('should serialize collection of enums', () => {
    const parser = api.parserForType<any>('ParserTesting.EnumCollections') as Parser<any>;
    const value = {
      color: Color.Yellow,
      colors: [Color.Red, Color.Green, Color.Black],
      permission: Permission.Read | Permission.Write,
      permissions: [Permission.Read, Permission.Read | Permission.Execute],
    };
    expect(parser.serialize(value, api.options)).toEqual({
      color: 'Yellow',
      colors: ['Red', 'Green', 'Black'],
      permission: 'Read,Write',
      permissions: ['Read', 'Read,Execute'],
    });
    expect(parser.serialize(value, { ...api.options, stringAsEnum: false })).toEqual({
      color: `ParserTesting.Color'Yellow'`,
      colors: [
        `ParserTesting.Color'Red'`,
        `ParserTesting.Color'Green'`,
        `ParserTesting.Color'Black'`,
      ],
      permission: `ParserTesting.Permission'Read,Write'`,
      permissions: [`ParserTesting.Permission'Read'`, `ParserTesting.Permission'Read,Execute'`],
    });
  });

  it('should round-trip empty collection of enums', () => {
    const parser = api.parserForType<any>('ParserTesting.EnumCollections') as Parser<any>;
    const result = parser.deserialize({ colors: [], permissions: [] }, api.options);
    expect(result).toEqual({ colors: [], permissions: [] });
    expect(parser.serialize(result, api.options)).toEqual({ colors: [], permissions: [] });
  });

  it('should encode collection of enums', () => {
    const schema = api.findStructuredType<any>('ParserTesting.EnumCollections');
    const field = schema!.field('colors') as ODataStructuredTypeFieldParser<any>;
    expect(field.encode([Color.Red, Color.Black] as any, api.options)).toEqual([
      raw(`'Red'`),
      raw(`'Black'`),
    ]);
  });

  it('should serialize callable parameters', () => {
    const parameters = {
      Notes: 'asdf',
      Complexes: [
        {
          Number: 1,
          String: 'asdf1',
          Color: Color.Red,
        },
      ],
    };
    const parser = api.findCallable<any>('ParserTesting.TestingAction') as Parser<any>;
    const result = parser.serialize(parameters, api.options);
    expect(result).toEqual({
      Notes: 'asdf',
      Complexes: [
        {
          Number: 1,
          String: 'asdf1',
          Color: 'Red',
        },
      ],
    });
  });

  it('should validate callable enum parameters and preserve omitted parameters', () => {
    const parser = api.findCallable<any>('ParserTesting.TestingAction') as Parser<any>;
    const options = { ...api.options, strictEnums: true };

    expect(
      parser.serialize(
        { ColorParam: Color.Yellow, ColorsParam: [Color.Red] },
        options,
      ),
    ).toEqual({ ColorParam: 'Yellow', ColorsParam: ['Red'] });
    expect(parser.serialize({ ColorParam: undefined }, options)).toEqual({});
    expect(() => parser.serialize({ ColorParam: 99 }, options)).toThrow(/ParserTesting\.Color/);
    expect(() =>
      parser.encode({ ColorsParam: [Color.Red, 'Unknown'] }, options),
    ).toThrow(/ParserTesting\.Color/);
  });

  it('should defaults attrs for entity', () => {
    const schema = client.structuredTypeForType<Flight>(
      `${TRIPPIN_NAMESPACE}.Flight`,
    ) as ODataStructuredType<Flight>;
    expect(schema.parser.defaults()).toEqual({});
  });

  it('should resolve single key for entity', () => {
    const schema = client.structuredTypeForType<Flight>(
      `${TRIPPIN_NAMESPACE}.Flight`,
    ) as ODataStructuredType<Flight>;
    expect(
      schema.parser.resolveKey({
        PlanItemId: 34,
        ConfirmationCode: '0',
        StartsAt: new Date('2022-08-05T15:50:12.052Z'),
        Duration: 'M',
        SeatNumber: '0',
        FlightNumber: '0',
      }),
    ).toEqual(34);
  });

  it('should resolve key for entity', () => {
    const schema = client.structuredTypeForType<Flight>(
      `${TRIPPIN_NAMESPACE}.Flight`,
    ) as ODataStructuredType<Flight>;
    expect(
      schema.parser.resolveKey(
        {
          PlanItemId: 34,
          ConfirmationCode: '0',
          StartsAt: new Date('2022-08-05T15:50:12.052Z'),
          Duration: 'M',
          SeatNumber: '0',
          FlightNumber: '0',
        },
        { single: false },
      ),
    ).toEqual({ PlanItemId: 34 });
  });
});
