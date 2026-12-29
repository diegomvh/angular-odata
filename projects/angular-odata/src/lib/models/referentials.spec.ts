import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideZonelessChangeDetection } from '@angular/core';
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
