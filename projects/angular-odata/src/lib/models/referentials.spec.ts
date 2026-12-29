import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { computed, provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';

import { ODataClient } from '../client';
import { provideODataClient } from '../module';
import { EDM_PARSERS } from '../schema';
import { ODataApiConfig } from '../types';
import { ODataModel } from './model';
import { ModelInterface } from './options';

interface Customer {
  Id: number;
  Name?: string;
}
interface Order {
  Id: number;
  CustomerId?: number | null;
  Customer?: Customer | null;
}
type OrderModel = ODataModel<Order> & ModelInterface<Order>;

const ROOT = 'https://orders.test/';
const NAMESPACE = 'Shop';
const CONFIG = {
  name: 'Shop',
  serviceRootUrl: ROOT,
  version: '4.0',
  options: { stripMetadata: 'full', fetchPolicy: 'no-cache' },
  parsers: EDM_PARSERS,
  schemas: [
    {
      namespace: NAMESPACE,
      entities: [
        {
          name: 'Customer',
          keys: [{ name: 'Id' }],
          fields: {
            Id: { name: 'Id', type: 'Edm.Int32', nullable: false },
            Name: { name: 'Name', type: 'Edm.String' },
          },
        },
        {
          name: 'Order',
          keys: [{ name: 'Id' }],
          fields: {
            Id: { name: 'Id', type: 'Edm.Int32', nullable: false },
            CustomerId: { name: 'CustomerId', type: 'Edm.Int32' },
            Customer: {
              name: 'Customer',
              type: `${NAMESPACE}.Customer`,
              navigation: true,
              referentials: [{ property: 'CustomerId', referencedProperty: 'Id' }],
            },
          },
        },
      ],
      containers: [
        {
          name: 'Container',
          entitySets: [
            { name: 'Orders', entityType: `${NAMESPACE}.Order` },
            { name: 'Customers', entityType: `${NAMESPACE}.Customer` },
          ],
        },
      ],
    },
  ],
} as unknown as ODataApiConfig;

const ACME = { Id: 1, Name: 'Acme' };
const BOLT = { Id: 2, Name: 'Bolt' };

describe('Referential constraints in models', () => {
  let client: ODataClient;
  let http: HttpTestingController;

  beforeEach(async () => {
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        provideODataClient({ config: CONFIG }),
        provideHttpClient(),
        provideHttpClientTesting(),
      ],
    });
    client = TestBed.inject(ODataClient);
    await client.initialize();
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  const order = (data: Partial<Order>) =>
    client
      .entitySet<Order>('Orders', `${NAMESPACE}.Order`)
      .entity()
      .asModel(data, { reset: true }) as OrderModel;
  const customer = (data: Customer) =>
    client
      .entitySet<Customer>('Customers', `${NAMESPACE}.Customer`)
      .entity()
      .asModel(data, { reset: true });
  const setCustomer = async (model: OrderModel, value: ODataModel<Customer> | null) => {
    const promise = firstValueFrom(model.setReference('Customer', value));
    http
      .expectOne(`${ROOT}Orders(1)/Customer/$ref`)
      .flush(null, { status: 204, statusText: 'No Content' });
    await promise;
  };
  const unchanged = (model: OrderModel) => {
    expect(model.isModified({ include_navigation: true })).toBe(false);
    model.reset({ include_navigation: true });
  };

  it.each([
    ['without the previous entity', { Id: 1, CustomerId: 1 }],
    ['with the previous entity', { Id: 1, CustomerId: 1, Customer: ACME }],
  ])('should update the foreign key when setting a reference %s', async (_, data) => {
    const model = order(data);
    const bolt = customer(BOLT);
    await setCustomer(model, bolt);
    unchanged(model);
    expect(model.CustomerId).toEqual(2);
    expect(model.get('Customer')).toBe(bolt);
    expect(bolt.toJson()).toEqual(expect.objectContaining(BOLT));
  });

  it('should clear the foreign key when unsetting a reference', async () => {
    const model = order({ Id: 1, CustomerId: 1, Customer: ACME });
    await setCustomer(model, null);
    expect(model.get('Customer')).toBeNull();
    unchanged(model);
    expect(model.CustomerId).toBeNull();
    expect(model.get('Customer')).toBeNull();
  });

  it('should update the foreign key when fetching the entity', async () => {
    const model = order({ Id: 1, CustomerId: 1 });
    const promise = firstValueFrom(model.fetchAttribute('Customer'));
    http.expectOne(`${ROOT}Orders(1)/Customer`).flush(BOLT);
    await promise;
    unchanged(model);
    expect(model.CustomerId).toEqual(2);
  });

  it('should be unchanged when loaded with the entity', () => {
    const model = order({ Id: 1, Customer: BOLT });
    unchanged(model);
    expect(model.CustomerId).toEqual(2);
  });

  it('should keep the foreign key when the loaded entity has no key', () => {
    const model = order({ Id: 1, CustomerId: 1, Customer: { Name: 'Acme' } as Customer });
    expect(model.CustomerId).toEqual(1);
    expect(model.isModified()).toBe(false);
  });

  describe('identity of the entity', () => {
    const LOADED = { Id: 1, CustomerId: 1, Customer: ACME };
    const refetch = async (model: OrderModel, data: Partial<Order>) => {
      const promise = firstValueFrom(model.fetch());
      http.expectOne((r) => r.url.startsWith(`${ROOT}Orders(1)`)).flush(data);
      await promise;
    };
    const values = (model: any) => ({ Id: model.Id, Name: model.Name });

    it.each([
      ['the foreign key first', { Id: 1, CustomerId: 2, Customer: BOLT }],
      ['the entity first', { Id: 1, Customer: BOLT, CustomerId: 2 }],
    ])('should not turn an entity into another one when fetching %s', async (_, data) => {
      const model = order(LOADED);
      const other = order({ ...LOADED, Id: 7 });
      const acme = model.get('Customer');
      const bolt = customer(BOLT);
      expect(other.get('Customer')).toBe(acme);
      await refetch(model, data);
      expect(model.get('Customer')).toBe(bolt);
      expect(model.CustomerId).toEqual(2);
      expect(values(acme)).toEqual(ACME);
      expect(other.CustomerId).toEqual(1);
      expect(other.get('Customer')).toBe(acme);
      unchanged(model);
      unchanged(other);
    });

    it('should not hold an outdated entity when only the foreign key is fetched', async () => {
      const model = order(LOADED);
      const acme = model.get('Customer');
      await refetch(model, { Id: 1, CustomerId: 2 });
      expect(values(model.get('Customer'))).toEqual({ Id: 2, Name: undefined });
      expect(values(acme)).toEqual(ACME);
      unchanged(model);
      await refetch(model, { Id: 1, CustomerId: null });
      expect(model.get('Customer')).toBeNull();
      unchanged(model);
      await refetch(model, { Id: 1, CustomerId: 1 });
      expect(model.get('Customer')).toBeUndefined();
      unchanged(model);
    });

    it('should replace the entity with a local change of the data', () => {
      const model = order(LOADED);
      const acme = model.get('Customer');
      model.assign({ Customer: BOLT });
      expect(model.CustomerId).toEqual(2);
      expect(values(model.get('Customer'))).toEqual(BOLT);
      expect(model.isModified()).toBe(true);
      model.reset();
      expect(model.CustomerId).toEqual(1);
      expect(model.get('Customer')).toBe(acme);
      expect(values(acme)).toEqual(ACME);
    });

    it('should follow a local change of the foreign key', () => {
      const model = order(LOADED);
      const acme = model.get('Customer');
      const bolt = customer(BOLT);
      model.CustomerId = 2;
      expect(model.get('Customer')).toBe(bolt);
      model.CustomerId = 3;
      expect(values(model.get('Customer'))).toEqual({ Id: 3, Name: undefined });
      model.CustomerId = null;
      expect(model.get('Customer')).toBeNull();
      model.CustomerId = 2;
      expect(model.get('Customer')).toBe(bolt);
      expect(model.isModified()).toBe(true);
      model.reset();
      expect(model.get('Customer')).toBe(acme);
      expect(model.isModified({ include_navigation: true })).toBe(false);
      expect([values(acme), values(bolt)]).toEqual([ACME, BOLT]);
    });

    it('should reset the reference by path', () => {
      for (const path of ['Customer', 'CustomerId']) {
        const model = order(LOADED);
        const acme = model.get('Customer');
        model.set('Customer', customer(BOLT));
        model.reset({ path });
        expect(model.CustomerId).toEqual(1);
        expect(model.get('Customer')).toBe(acme);
        expect(values(acme)).toEqual(ACME);
        expect(model.isModified({ include_navigation: true })).toBe(false);
      }
    });

    it('should keep the instance of a new entity that gets its key', () => {
      const model = order({ Id: 1 });
      const created = customer({ Name: 'New' } as Customer);
      model.set('Customer', created);
      created.assign({ Id: 9, Name: 'New' }, { reset: true });
      expect(model.get('Customer')).toBe(created);
      expect(model.CustomerId).toEqual(9);
      model.assign({ Id: 1, CustomerId: 9, Customer: { Id: 9, Name: 'New' } }, { reset: true });
      expect(model.get('Customer')).toBe(created);
    });

    it('should keep an entity that the server sent as null', () => {
      const model = order({ Id: 1, Customer: null });
      expect(model.get('Customer')).toBeNull();
      expect(model.get('Customer')).toBeNull();
      unchanged(model);
    });

    it('should be stable in a computed', () => {
      const model = order(LOADED);
      let runs = 0;
      const name = computed(() => {
        runs++;
        return [model.CustomerId, model.get('Customer')?.Name];
      });
      expect(name()).toEqual([1, 'Acme']);
      customer(BOLT);
      model.CustomerId = 2;
      expect(name()).toEqual([2, 'Bolt']);
      const settled = (name(), runs);
      name();
      expect(runs).toEqual(settled);
    });
  });

  it('should not be modified by creating the entity from the foreign key', () => {
    const model = order({ Id: 1, CustomerId: 1 });
    const created = model.getAttribute('Customer') as ODataModel<Customer>;
    expect(created.isModified()).toBe(false);
    unchanged(model);
    expect(created.key()).toEqual(1);
    expect(model.get('Customer')).toBe(created);
  });

  it('should keep local changes of the foreign key as changes', () => {
    const model = order({ Id: 1, CustomerId: 1 });
    model.CustomerId = 2;
    // Creates the entity from the foreign key
    expect((model.getAttribute('Customer') as ODataModel<Customer>).key()).toEqual(2);
    expect(model.isModified()).toBe(true);
    model.reset();
    expect(model.CustomerId).toEqual(1);

    model.set('Customer', customer(BOLT));
    expect(model.CustomerId).toEqual(2);
    expect(model.isModified()).toBe(true);
  });
});
