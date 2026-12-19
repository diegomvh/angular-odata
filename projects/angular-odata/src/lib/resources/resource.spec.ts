import { TestBed } from '@angular/core/testing';
import { ODataMetadataResource, ODataEntitySetResource, ODataBatchResource } from './types';
import {
  ODataFunctionResource,
  ODataActionResource,
  ODataCountResource,
  ODataMediaResource,
  ODataNavigationPropertyResource,
  ODataReferenceResource,
} from './types';
import { raw } from './query';
import { ODataClient } from '../client';
import { ODataApi } from '../api';
import { ODataRequest } from './request';
import { ODataResponse } from './response';
import { provideODataClient } from '../module';
import { Person, Photo } from '../trippin.config';
import { HttpHeaders, provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { EMPTY } from 'rxjs';

const SERVICE_ROOT = 'https://services.odata.org/v4/TripPinServiceRW/';
const ENTITY_SET = 'People';

describe('ODataResource callable nullability', () => {
  const api = new ODataApi({
    serviceRootUrl: SERVICE_ROOT,
    schemas: [
      {
        namespace: 'Test',
        entities: [{ name: 'Complex', fields: { value: { type: 'Edm.String' } } }],
        callables: ['Process', 'Lookup'].map((name) => ({
          name,
          parameters: {
            value: { name: 'value', type: 'Test.Complex' },
            values: { name: 'values', type: 'Test.Complex', collection: true },
            strict: { name: 'strict', type: 'Edm.String', nullable: false },
            strictValues: {
              name: 'strictValues',
              type: 'Test.Complex',
              collection: true,
              nullable: false,
            },
          },
        })),
      },
    ],
  });
  api.configure();

  it('should serialize action request bodies and reject invalid nulls', () => {
    const resource = api.action<any, any>('Test.Process');
    const request = (body: any) =>
      new ODataRequest({ api, resource, method: 'POST', body, observe: 'response' });
    expect(
      request({ value: null, values: [null, { value: 'x' }], strict: undefined }).body,
    ).toEqual({ value: null, values: [null, { value: 'x' }] });
    expect(() => request({ strict: null })).toThrow("Parameter 'strict' does not allow null");
    expect(() => request({ strictValues: [null] })).toThrow(
      "Parameter 'strictValues' does not allow null elements",
    );
    expect(() => request({ values: null })).toThrow("Collection parameter 'values' cannot be null");
  });

  it('should render null function arguments and aliases and reject invalid nulls', () => {
    const resource = api.function<any, any>('Test.Lookup');
    const params = { value: null, values: [null, { value: 'x' }], strict: undefined };
    expect(resource.parameters(params).toString()).toBe(
      'Test.Lookup(value=null,values=[null,{"value":"x"}])',
    );
    expect(resource.parameters(params, { alias: true }).toString()).toBe(
      'Test.Lookup(value=@value,values=@values)?@value=null&@values=[null,{"value":"x"}]',
    );
    expect(() => resource.parameters({ strict: null })).toThrow(
      "Parameter 'strict' does not allow null",
    );
    expect(() => resource.parameters({ strictValues: [null] })).toThrow(
      "Parameter 'strictValues' does not allow null elements",
    );
    expect(() => resource.parameters({ values: null })).toThrow(
      "Collection parameter 'values' cannot be null",
    );
  });

  it('should create callable requests with the encoded null values', () => {
    const requests: ODataRequest<any>[] = [];
    api.captureRequests(
      (request) => {
        requests.push(request);
        return EMPTY;
      },
      () => {
        api.action<any, any>('Test.Process').call({ value: null, values: [null] });
        api.function<any, any>('Test.Lookup').call({ value: null, values: [null] });
        expect(() => api.action<any, any>('Test.Process').call({ strict: null })).toThrow(
          "Parameter 'strict' does not allow null",
        );
        expect(() => api.function<any, any>('Test.Lookup').call({ strict: null })).toThrow(
          "Parameter 'strict' does not allow null",
        );
      },
    );
    expect(requests).toHaveLength(2);
    expect(requests[0].body).toEqual({ value: null, values: [null] });
    expect(requests[1].path).toBe('Test.Lookup(value=null,values=[null])');
  });

  it('should use the nullability of the selected binding', () => {
    const boundApi = new ODataApi({
      serviceRootUrl: SERVICE_ROOT,
      schemas: [
        {
          namespace: 'Test',
          entities: [
            { name: 'First', fields: {} },
            { name: 'Second', fields: {} },
          ],
          callables: [
            {
              name: 'Update',
              bound: true,
              parameters: {
                binding: { name: 'binding', type: 'Test.First' },
                value: { name: 'value', type: 'Edm.String', nullable: true },
              },
            },
            {
              name: 'Update',
              bound: true,
              parameters: {
                binding: { name: 'binding', type: 'Test.Second' },
                value: { name: 'value', type: 'Edm.String', nullable: false },
              },
            },
          ],
        },
      ],
    });
    boundApi.configure();
    const action = (type: string) =>
      ODataEntitySetResource.factory(boundApi, {
        path: 'Entities',
        type,
      })
        .entity(1)
        .action<any, any>('Test.Update');
    const request = (type: string) =>
      new ODataRequest({
        api: boundApi,
        resource: action(type),
        method: 'POST',
        body: { value: null },
        observe: 'response',
      });
    expect(request('Test.First').body).toEqual({ value: null });
    expect(() => request('Test.Second')).toThrow("Parameter 'value' does not allow null");
  });
});

describe('ODataResource exact numeric values', () => {
  ['Edm.Int64', 'Edm.Decimal'].forEach((type) => {
    it(`should preserve ${type} entity fields, collections, primitive responses and key literals`, () => {
      const api = new ODataApi({
        serviceRootUrl: SERVICE_ROOT,
        options: { numericAsString: true, accept: { ieee754Compatible: true } },
        schemas: [
          {
            namespace: 'Test',
            entities: [
              {
                name: 'Exact',
                keys: [{ name: 'Id' }],
                fields: {
                  Id: { type },
                  Values: { type, collection: true },
                },
              },
            ],
          },
        ],
      });
      api.configure();
      const exact = type === 'Edm.Int64' ? '9007199254740993' : '1234567890.12345678901234567890';
      const resource = ODataEntitySetResource.factory<{ Id: string; Values: string[] }>(api, {
        path: 'Exacts',
        type: 'Test.Exact',
      }).entity({ Id: exact });
      const body = { Id: exact, Values: [exact, '0'] };
      const request = new ODataRequest({
        api,
        resource,
        method: 'PATCH',
        body,
        observe: 'response',
      });
      expect(resource.toString()).toBe(`Exacts(${exact})`);
      expect(JSON.stringify(request.body)).toBe(JSON.stringify(body));
      const response = new ODataResponse({
        api,
        resource,
        body,
        status: 200,
        statusText: 'OK',
        headers: new HttpHeaders({ 'Content-Type': 'application/json;IEEE754Compatible=true' }),
      });
      expect(response.entity().entity).toEqual(body);
      const primitive = new ODataResponse({
        api,
        resource: resource.property<string>('Id'),
        body: exact,
        status: 200,
        statusText: 'OK',
        headers: new HttpHeaders({ 'Content-Type': 'application/json;IEEE754Compatible=true' }),
      });
      expect(primitive.value()).toBe(exact);
    });
  });
});

describe('ODataResource', () => {
  beforeEach(async () => {
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        provideODataClient({
          config: {
            serviceRootUrl: SERVICE_ROOT,
          },
        }),
        provideHttpClient(),
        provideHttpClientTesting(),
      ],
    });
    await TestBed.inject(ODataClient).initialize();
  });

  it('should create batch resource', () => {
    let client: ODataClient = TestBed.inject<ODataClient>(ODataClient);
    const metadata: ODataBatchResource = ODataBatchResource.factory(client.defaultApi());
    expect(metadata.toString()).toEqual('$batch');
  });

  it('should create metadata resource', () => {
    let client: ODataClient = TestBed.inject<ODataClient>(ODataClient);
    const metadata: ODataMetadataResource = ODataMetadataResource.factory(client.defaultApi());
    expect(metadata.toString()).toEqual('$metadata');
  });

  it('should create entitySet resource', () => {
    let client: ODataClient = TestBed.inject<ODataClient>(ODataClient);
    const set: ODataEntitySetResource<Person> = ODataEntitySetResource.factory<Person>(
      client.defaultApi(),
      {
        path: ENTITY_SET,
      },
    );
    expect(set.toString()).toEqual('People');
  });

  it('should create entity resource with string key', () => {
    let client: ODataClient = TestBed.inject<ODataClient>(ODataClient);
    const set: ODataEntitySetResource<Person> = ODataEntitySetResource.factory<Person>(
      client.defaultApi(),
      {
        path: ENTITY_SET,
      },
    );
    const entity = set.entity('russellwhyte');
    expect(entity.toString()).toEqual("People('russellwhyte')");
  });

  it('should create entity resource with number key', () => {
    let client: ODataClient = TestBed.inject<ODataClient>(ODataClient);
    const set: ODataEntitySetResource<Person> = ODataEntitySetResource.factory<Person>(
      client.defaultApi(),
      {
        path: ENTITY_SET,
      },
    );
    const entity = set.entity(1);
    expect(entity.toString()).toEqual('People(1)');
  });

  it('should create entity resource with guid key', () => {
    let client: ODataClient = TestBed.inject<ODataClient>(ODataClient);
    const set: ODataEntitySetResource<Person> = ODataEntitySetResource.factory<Person>(
      client.defaultApi(),
      {
        path: ENTITY_SET,
      },
    );
    const entity = set.entity(raw('cd5977c2-4a64-42de-b2fc-7fe4707c65cd'));
    expect(entity.toString()).toEqual('People(cd5977c2-4a64-42de-b2fc-7fe4707c65cd)');
  });

  it('should create entity resource with object composite guid key', () => {
    let client: ODataClient = TestBed.inject<ODataClient>(ODataClient);
    const set: ODataEntitySetResource<Person> = ODataEntitySetResource.factory<Person>(
      client.defaultApi(),
      {
        path: ENTITY_SET,
      },
    );
    const entity = set.entity({
      id1: raw('cd5977c2-4a64-42de-b2fc-7fe4707c65cd'),
      id2: 1,
    });
    expect(entity.toString()).toEqual('People(id1=cd5977c2-4a64-42de-b2fc-7fe4707c65cd,id2=1)');
  });

  it('should create entity resource with object simple key', () => {
    let client: ODataClient = TestBed.inject<ODataClient>(ODataClient);
    const set: ODataEntitySetResource<Person> = ODataEntitySetResource.factory<Person>(
      client.defaultApi(),
      {
        path: ENTITY_SET,
      },
    );
    const entity = set.entity({ id: 1 });
    expect(entity.toString()).toEqual('People(1)');
  });

  it('should create entity resource with object composite key', () => {
    let client: ODataClient = TestBed.inject<ODataClient>(ODataClient);
    const set: ODataEntitySetResource<Person> = ODataEntitySetResource.factory<Person>(
      client.defaultApi(),
      {
        path: ENTITY_SET,
      },
    );
    const entity = set.entity({ id1: 1, id2: 2 });
    expect(entity.toString()).toEqual('People(id1=1,id2=2)');
  });

  it('should create collection function', () => {
    let client: ODataClient = TestBed.inject<ODataClient>(ODataClient);
    const set: ODataEntitySetResource<Person> = ODataEntitySetResource.factory<Person>(
      client.defaultApi(),
      {
        path: ENTITY_SET,
      },
    );
    const fun: ODataFunctionResource<any, any> = set.function<any, any>('NS.MyFunction');
    expect(fun.toString()).toEqual('People/NS.MyFunction()');
  });

  it('should create collection function with nos parenthesis', () => {
    let client: ODataClient = TestBed.inject<ODataClient>(ODataClient);
    const set: ODataEntitySetResource<Person> = ODataEntitySetResource.factory<Person>(
      client.defaultApi(),
      {
        path: ENTITY_SET,
      },
    );
    const fun: ODataFunctionResource<any, any> = set.function<any, any>('NS.MyFunction');
    expect(fun.toString({ nonParenthesisForEmptyParameterFunction: true })).toEqual(
      'People/NS.MyFunction',
    );
  });

  it('should create entity function', () => {
    let client: ODataClient = TestBed.inject<ODataClient>(ODataClient);
    const set: ODataEntitySetResource<Person> = ODataEntitySetResource.factory<Person>(
      client.defaultApi(),
      {
        path: ENTITY_SET,
      },
    );
    const entity = set.entity('russellwhyte');
    const fun: ODataFunctionResource<any, any> = entity.function<any, any>('NS.MyFunction');
    expect(fun.toString()).toEqual("People('russellwhyte')/NS.MyFunction()");
  });

  it('should create entity function non parenthesis', () => {
    let client: ODataClient = TestBed.inject<ODataClient>(ODataClient);
    const set: ODataEntitySetResource<Person> = ODataEntitySetResource.factory<Person>(
      client.defaultApi(),
      {
        path: ENTITY_SET,
      },
    );
    const entity = set.entity('russellwhyte');
    const fun: ODataFunctionResource<any, any> = entity.function<any, any>('NS.MyFunction');
    expect(fun.toString({ nonParenthesisForEmptyParameterFunction: true })).toEqual(
      "People('russellwhyte')/NS.MyFunction",
    );
  });

  it('should create entity function and change parameters', () => {
    let client: ODataClient = TestBed.inject<ODataClient>(ODataClient);
    const set: ODataEntitySetResource<Person> = ODataEntitySetResource.factory<Person>(
      client.defaultApi(),
      {
        path: ENTITY_SET,
      },
    );
    const entity = set.entity('russellwhyte');
    let fun: ODataFunctionResource<any, any> = entity
      .function<any, any>('NS.MyFunction')
      .parameters({ arg1: 1, arg2: 2 });
    expect(fun.toString()).toEqual("People('russellwhyte')/NS.MyFunction(arg1=1,arg2=2)");
    fun = fun.parameters({ arg1: 10, arg2: 20 });
    expect(fun.toString()).toEqual("People('russellwhyte')/NS.MyFunction(arg1=10,arg2=20)");
    fun = fun.parameters({ arg1: 10, arg2: 20 }, { alias: true });
    expect(fun.toString()).toEqual(
      "People('russellwhyte')/NS.MyFunction(arg1=@arg1,arg2=@arg2)?@arg1=10&@arg2=20",
    );
    fun = fun.parameters(null);
    expect(fun.toString()).toEqual("People('russellwhyte')/NS.MyFunction()");
  });

  it('should create entity function with all parameters', () => {
    let client: ODataClient = TestBed.inject<ODataClient>(ODataClient);
    const set: ODataEntitySetResource<Person> = ODataEntitySetResource.factory<Person>(
      client.defaultApi(),
      {
        path: ENTITY_SET,
      },
    );
    const entity = set.entity('russellwhyte');
    const fun: ODataFunctionResource<any, any> = entity
      .function<any, any>('NS.MyFunction')
      .parameters({ arg1: 1, arg2: 2 });
    expect(fun.toString()).toEqual("People('russellwhyte')/NS.MyFunction(arg1=1,arg2=2)");
  });

  it('should create entity function with some parameters', () => {
    let client: ODataClient = TestBed.inject<ODataClient>(ODataClient);
    const set: ODataEntitySetResource<Person> = ODataEntitySetResource.factory<Person>(
      client.defaultApi(),
      {
        path: ENTITY_SET,
      },
    );
    const entity = set.entity('russellwhyte');
    const fun: ODataFunctionResource<any, any> = entity
      .function<any, any>('NS.MyFunction')
      .parameters({ arg1: 1, arg2: undefined });
    expect(fun.toString()).toEqual("People('russellwhyte')/NS.MyFunction(arg1=1)");
  });

  it('should create entity function with null parameter', () => {
    let client: ODataClient = TestBed.inject<ODataClient>(ODataClient);
    const set: ODataEntitySetResource<Person> = ODataEntitySetResource.factory<Person>(
      client.defaultApi(),
      {
        path: ENTITY_SET,
      },
    );
    const entity = set.entity('russellwhyte');
    const fun: ODataFunctionResource<any, any> = entity
      .function<any, any>('NS.MyFunction')
      .parameters({ arg1: 1, arg2: null });
    expect(fun.toString()).toEqual("People('russellwhyte')/NS.MyFunction(arg1=1,arg2=null)");
  });

  it('should create entity function with alias parameters', () => {
    let client: ODataClient = TestBed.inject<ODataClient>(ODataClient);
    const set: ODataEntitySetResource<Person> = ODataEntitySetResource.factory<Person>(
      client.defaultApi(),
      {
        path: ENTITY_SET,
      },
    );
    const entity = set.entity('russellwhyte');
    const fun: ODataFunctionResource<any, any> = entity
      .function<any, any>('NS.MyFunction')
      .parameters({ arg1: 1, arg2: 2 }, { alias: true });
    expect(fun.toString()).toEqual(
      "People('russellwhyte')/NS.MyFunction(arg1=@arg1,arg2=@arg2)?@arg1=1&@arg2=2",
    );
  });

  it('should create collection action', () => {
    let client: ODataClient = TestBed.inject<ODataClient>(ODataClient);
    const set: ODataEntitySetResource<Person> = ODataEntitySetResource.factory<Person>(
      client.defaultApi(),
      {
        path: ENTITY_SET,
      },
    );
    const act: ODataActionResource<any, any> = set.action<any, any>('NS.MyAction');
    expect(act.toString()).toEqual('People/NS.MyAction');
  });

  it('should create entity action', () => {
    let client: ODataClient = TestBed.inject<ODataClient>(ODataClient);
    const set: ODataEntitySetResource<Person> = ODataEntitySetResource.factory<Person>(
      client.defaultApi(),
      {
        path: ENTITY_SET,
      },
    );
    const entity = set.entity('russellwhyte');
    const act: ODataActionResource<any, any> = entity.action<any, any>('NS.MyAction');
    expect(act.toString()).toEqual("People('russellwhyte')/NS.MyAction");
  });

  it('should create collection count', () => {
    let client: ODataClient = TestBed.inject<ODataClient>(ODataClient);
    const set: ODataEntitySetResource<Person> = ODataEntitySetResource.factory<Person>(
      client.defaultApi(),
      {
        path: ENTITY_SET,
      },
    );
    const count: ODataCountResource<Person> = set.count();
    expect(count.toString()).toEqual('People/$count');
  });

  it('should create entity navigation', () => {
    let client: ODataClient = TestBed.inject<ODataClient>(ODataClient);
    const set: ODataEntitySetResource<Person> = ODataEntitySetResource.factory<Person>(
      client.defaultApi(),
      {
        path: ENTITY_SET,
      },
    );
    const entity = set.entity('russellwhyte');
    const friends: ODataNavigationPropertyResource<Person> =
      entity.navigationProperty<Person>('Friends');
    expect(friends.toString()).toEqual("People('russellwhyte')/Friends");
  });

  it('should create entity single navigation with string key', () => {
    let client: ODataClient = TestBed.inject<ODataClient>(ODataClient);
    const set: ODataEntitySetResource<Person> = ODataEntitySetResource.factory<Person>(
      client.defaultApi(),
      {
        path: ENTITY_SET,
      },
    );
    const entity = set.entity('russellwhyte');
    const friends: ODataNavigationPropertyResource<Person> =
      entity.navigationProperty<Person>('Friends');
    const friend = friends.key('mirsking');
    expect(friend.toString()).toEqual("People('russellwhyte')/Friends('mirsking')");
  });

  it('should create entity single navigation with number key', () => {
    let client: ODataClient = TestBed.inject<ODataClient>(ODataClient);
    const set: ODataEntitySetResource<Person> = ODataEntitySetResource.factory<Person>(
      client.defaultApi(),
      {
        path: ENTITY_SET,
      },
    );
    const entity = set.entity('russellwhyte');
    const friends: ODataNavigationPropertyResource<Person> =
      entity.navigationProperty<Person>('Friends');
    const friend = friends.key(1);
    expect(friend.toString()).toEqual("People('russellwhyte')/Friends(1)");
  });

  it('should create entity single navigation and return keys', () => {
    let client: ODataClient = TestBed.inject<ODataClient>(ODataClient);
    const set: ODataEntitySetResource<Person> = ODataEntitySetResource.factory<Person>(
      client.defaultApi(),
      {
        path: ENTITY_SET,
      },
    );
    const entity = set.entity('russellwhyte');
    const friends: ODataNavigationPropertyResource<Person> =
      entity.navigationProperty<Person>('Friends');
    const friend = friends.key(1);
    friend.segment((s) => expect(s.keys()).toEqual(['russellwhyte', 1]));
  });

  it('should create entity single navigation and set keys', () => {
    let client: ODataClient = TestBed.inject<ODataClient>(ODataClient);
    const set: ODataEntitySetResource<Person> = ODataEntitySetResource.factory<Person>(
      client.defaultApi(),
      {
        path: ENTITY_SET,
      },
    );
    const entity = set.entity();
    const friends: ODataNavigationPropertyResource<Person> =
      entity.navigationProperty<Person>('Friends');
    const friend = friends.key(1);
    const other = friend.keys(['other', 3]);
    expect(other.toString()).toEqual("People('other')/Friends(3)");
  });

  it('should create entity single navigation with guid key', () => {
    let client: ODataClient = TestBed.inject<ODataClient>(ODataClient);
    const set: ODataEntitySetResource<Person> = ODataEntitySetResource.factory<Person>(
      client.defaultApi(),
      {
        path: ENTITY_SET,
      },
    );
    const entity = set.entity('russellwhyte');
    const friends: ODataNavigationPropertyResource<Person> =
      entity.navigationProperty<Person>('Friends');
    const friend = friends.key(raw('cd5977c2-4a64-42de-b2fc-7fe4707c65cd'));
    expect(friend.toString()).toEqual(
      "People('russellwhyte')/Friends(cd5977c2-4a64-42de-b2fc-7fe4707c65cd)",
    );
  });

  it('should create entity single navigation with object simple key', () => {
    let client: ODataClient = TestBed.inject<ODataClient>(ODataClient);
    const set: ODataEntitySetResource<Person> = ODataEntitySetResource.factory<Person>(
      client.defaultApi(),
      {
        path: ENTITY_SET,
      },
    );
    const entity = set.entity('russellwhyte');
    const friends: ODataNavigationPropertyResource<Person> =
      entity.navigationProperty<Person>('Friends');
    const friend = friends.key({ id: 1 });
    expect(friend.toString()).toEqual("People('russellwhyte')/Friends(1)");
  });

  it('should create entity single navigation with object composite key', () => {
    let client: ODataClient = TestBed.inject<ODataClient>(ODataClient);
    const set: ODataEntitySetResource<Person> = ODataEntitySetResource.factory<Person>(
      client.defaultApi(),
      {
        path: ENTITY_SET,
      },
    );
    const entity = set.entity('russellwhyte');
    const friends: ODataNavigationPropertyResource<Person> =
      entity.navigationProperty<Person>('Friends');
    const friend = friends.key({ id1: 1, id2: 2 });
    expect(friend.toString()).toEqual("People('russellwhyte')/Friends(id1=1,id2=2)");
  });

  it('should create entity multiple navigation', () => {
    let client: ODataClient = TestBed.inject<ODataClient>(ODataClient);
    const set: ODataEntitySetResource<Person> = ODataEntitySetResource.factory<Person>(
      client.defaultApi(),
      {
        path: ENTITY_SET,
      },
    );
    const entity = set.entity('russellwhyte');
    const mirsking: ODataNavigationPropertyResource<Person> = entity
      .navigationProperty<Person>('Friends')
      .key('mirsking');
    expect(mirsking.toString()).toEqual("People('russellwhyte')/Friends('mirsking')");
    const photo = mirsking.navigationProperty<Photo>('Photo');
    expect(photo.toString()).toEqual("People('russellwhyte')/Friends('mirsking')/Photo");
  });

  it('should create entity navigation media', () => {
    let client: ODataClient = TestBed.inject<ODataClient>(ODataClient);
    const set: ODataEntitySetResource<Person> = ODataEntitySetResource.factory<Person>(
      client.defaultApi(),
      {
        path: ENTITY_SET,
      },
    );
    const entity = set.entity('russellwhyte');
    const photo: ODataMediaResource = entity.navigationProperty<Photo>('Photo').media();
    expect(photo.toString()).toEqual("People('russellwhyte')/Photo/$value");
  });

  it('should create entity recursive navigation', () => {
    let client: ODataClient = TestBed.inject<ODataClient>(ODataClient);
    const set: ODataEntitySetResource<Person> = ODataEntitySetResource.factory<Person>(
      client.defaultApi(),
      {
        path: ENTITY_SET,
      },
    );
    const entity = set.entity('russellwhyte');
    const mirsking: ODataNavigationPropertyResource<Person> = entity
      .navigationProperty<Person>('Friends')
      .key('mirsking');
    expect(mirsking.toString()).toEqual("People('russellwhyte')/Friends('mirsking')");
    const keithpinckney = mirsking.navigationProperty<Person>('Friends').key('keithpinckney');
    expect(keithpinckney.toString()).toEqual(
      "People('russellwhyte')/Friends('mirsking')/Friends('keithpinckney')",
    );
  });

  it('should create collection navigation reference', () => {
    let client: ODataClient = TestBed.inject<ODataClient>(ODataClient);
    const set: ODataEntitySetResource<Person> = ODataEntitySetResource.factory<Person>(
      client.defaultApi(),
      {
        path: ENTITY_SET,
      },
    );
    const entity = set.entity('russellwhyte');
    const mirsking: ODataReferenceResource<Person> = entity
      .navigationProperty<Person>('Friends')
      .key('mirsking')
      .reference();
    expect(mirsking.toString()).toEqual("People('russellwhyte')/Friends('mirsking')/$ref");
  });

  /*
  it('should detect parent resources', () => {
    let client: ODataClient = TestBed.inject<ODataClient>(ODataClient);
    const set: ODataEntitySetResource<Person> =
      ODataEntitySetResource.factory<Person>(client.defaultApi(), {
        path: ENTITY_SET,
      });
    const entity = set.entity('russellwhyte');
    const mirsking: ODataNavigationPropertyResource<Person> = entity
      .navigationProperty<Person>('Friends')
      .key('mirsking');
    const keithpinckney = mirsking
      .navigationProperty<Person>('Friends')
      .key('keithpinckney');
    expect(entity.isParentOf(mirsking)).toBeTruthy();
    expect(mirsking.isParentOf(keithpinckney)).toBeTruthy();
    expect(set.isParentOf(entity)).toBeTruthy();
    expect(set.isParentOf(mirsking)).toBeTruthy();
    expect(set.isParentOf(keithpinckney)).toBeTruthy();
  });

  it('should detect child resources', () => {
    let client: ODataClient = TestBed.inject<ODataClient>(ODataClient);
    const set: ODataEntitySetResource<Person> =
      ODataEntitySetResource.factory<Person>(client.defaultApi(), {
        path: ENTITY_SET,
      });
    const entity = set.entity('russellwhyte');
    const mirsking: ODataNavigationPropertyResource<Person> = entity
      .navigationProperty<Person>('Friends')
      .key('mirsking');
    const keithpinckney = mirsking
      .navigationProperty<Person>('Friends')
      .key('keithpinckney');
    expect(mirsking.isChildOf(entity)).toBeTruthy();
    expect(keithpinckney.isChildOf(mirsking)).toBeTruthy();
    expect(keithpinckney.isChildOf(entity)).toBeTruthy();
    expect(keithpinckney.isChildOf(set)).toBeTruthy();
  });
  */

  it('should detect equals by path resources', () => {
    let client: ODataClient = TestBed.inject<ODataClient>(ODataClient);
    const set1: ODataEntitySetResource<Person> = ODataEntitySetResource.factory<Person>(
      client.defaultApi(),
      {
        path: ENTITY_SET,
      },
    );
    const entity1 = set1.entity('russellwhyte');
    const set2: ODataEntitySetResource<Person> = ODataEntitySetResource.factory<Person>(
      client.defaultApi(),
      {
        path: ENTITY_SET,
      },
    );
    const entity2 = set2.entity('russellwhyte').query((q) => q.expand({ Friends: {} }));
    expect(entity1.isEqualTo(entity2, 'path')).toBeTruthy();
  });

  it('should detect equals by params resources', () => {
    let client: ODataClient = TestBed.inject<ODataClient>(ODataClient);
    const set1: ODataEntitySetResource<Person> = ODataEntitySetResource.factory<Person>(
      client.defaultApi(),
      {
        path: ENTITY_SET,
      },
    );
    const entity1 = set1.entity('russell').query((q) => q.expand({ Friends: {} }));
    const set2: ODataEntitySetResource<Person> = ODataEntitySetResource.factory<Person>(
      client.defaultApi(),
      {
        path: ENTITY_SET,
      },
    );
    const entity2 = set2.entity('russellwhyte').query((q) => q.expand({ Friends: {} }));
    expect(entity1.isEqualTo(entity2, 'params')).toBeTruthy();
  });

  it('should detect equals resources', () => {
    let client: ODataClient = TestBed.inject<ODataClient>(ODataClient);
    const set1: ODataEntitySetResource<Person> = ODataEntitySetResource.factory<Person>(
      client.defaultApi(),
      {
        path: ENTITY_SET,
      },
    );
    const entity1 = set1.entity('russellwhyte').query((q) => q.expand({ Friends: {} }));
    const set2: ODataEntitySetResource<Person> = ODataEntitySetResource.factory<Person>(
      client.defaultApi(),
      {
        path: ENTITY_SET,
      },
    );
    const entity2 = set2.entity('russellwhyte').query((q) => q.expand({ Friends: {} }));
    expect(entity1.isEqualTo(entity2)).toBeTruthy();
  });

  it('should render big and nested query', () => {
    let client: ODataClient = TestBed.inject<ODataClient>(ODataClient);
    const set1: ODataEntitySetResource<Person> = ODataEntitySetResource.factory<Person>(
      client.defaultApi(),
      {
        path: ENTITY_SET,
      },
    );
    let russellwhyte = set1.entity('russellwhyte').query((q) => {
      q.expand(({ e, t }) =>
        e()
          .field(t.Friends, (f) =>
            f.expand(({ e, t }) =>
              e()
                .field(t.Friends, (f) => {
                  f.orderBy(({ e, t }) => e().ascending(t.FirstName));
                  f.top(1);
                  f.skip(1);
                  f.levels(1);
                  f.count();
                })
                .field(t.Photo)
                .field(t.Trips, (f) => {
                  f.filter(({ e, t, f }) =>
                    e()
                      .any(t.PlanItems, ({ e, t }) => e().startsWith(t.ConfirmationCode, 'CO'))
                      .eq(f.year(t.EndsAt), 1980)
                      .or(e().eq(f.year(t.StartsAt), 1980).eq(f.year(t.EndsAt), 1981)),
                  );
                  f.expand(({ e, t }) =>
                    e()
                      .field(t.Photos)
                      .field(t.PlanItems, (f) =>
                        f.filter(({ e, t }) => e().startsWith(t.Description, 'My')),
                      ),
                  );
                }),
            ),
          )
          .field(t.Photo)
          .field(t.Trips),
      );
    });
    expect(russellwhyte.toString()).toEqual(
      "People('russellwhyte')?$expand=Friends($expand=Friends($orderBy=FirstName asc;$skip=1;$top=1;$count=true;$levels=1),Photo,Trips($expand=Photos,PlanItems($filter=startswith(Description, 'My'));$filter=(PlanItems/any(p:startswith(p/ConfirmationCode, 'CO')) and year(EndsAt) eq 1980) or (year(StartsAt) eq 1980 and year(EndsAt) eq 1981))),Photo,Trips",
    );
  });
});
