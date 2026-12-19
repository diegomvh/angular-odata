import { ODataCallableParser } from './callable';
import { EDM_PARSERS } from './edm';
import { ODataApi } from '../../api';
import { raw } from '../../resources/query';

describe('ODataCallableParser', () => {
  it('should keep an unbound parameter named bindingParameter', () => {
    const parser = new ODataCallableParser(
      {
        name: 'Echo',
        bound: false,
        parameters: { bindingParameter: { name: 'bindingParameter', type: 'Edm.String' } },
      },
      'Test',
    );
    parser.configure({ options: {}, parserForType: (type) => EDM_PARSERS[type] });
    expect(parser.binding()).toBeUndefined();
    expect(parser.serialize({ bindingParameter: 'hello' })).toEqual({ bindingParameter: 'hello' });
    expect(parser.encode({ bindingParameter: 'hello' })).toEqual({ bindingParameter: 'hello' });
  });

  it('should preserve nullable values and elements without passing them to type parsers', () => {
    const api = new ODataApi({
      serviceRootUrl: 'https://example.test/',
      schemas: [
        {
          namespace: 'Test',
          entities: [{ name: 'Complex', fields: { date: { type: 'Edm.Date' } } }],
          callables: [
            {
              name: 'Process',
              parameters: {
                complex: { name: 'complex', type: 'Test.Complex' },
                date: { name: 'date', type: 'Edm.Date', nullable: true },
                items: { name: 'items', type: 'Test.Complex', collection: true },
                dates: { name: 'dates', type: 'Edm.Date', collection: true, nullable: true },
                omitted: { name: 'omitted', type: 'Edm.String', nullable: false },
              },
            },
          ],
        },
      ],
    });
    api.configure();
    const parser = api.findCallable('Test.Process')!.parser;
    const date = new Date('2024-01-02T00:00:00Z');
    const params = {
      complex: null,
      date: null,
      items: [null, { date }],
      dates: [null, date],
      omitted: undefined,
    };
    expect(parser.serialize(params)).toEqual({
      complex: null,
      date: null,
      items: [null, { date: '2024-01-02' }],
      dates: [null, '2024-01-02'],
    });
    expect(parser.encode(params)).toEqual({
      complex: raw('null'),
      date: raw('null'),
      items: [raw('null'), raw('{"date":"2024-01-02"}')],
      dates: [raw('null'), raw('2024-01-02')],
    });
  });

  it('should reject null for non-nullable parameters and collection elements', () => {
    const parser = new ODataCallableParser(
      {
        name: 'Process',
        parameters: {
          scalar: { name: 'scalar', type: 'Edm.String', nullable: false },
          items: { name: 'items', type: 'Edm.String', collection: true, nullable: false },
          nullableItems: {
            name: 'nullableItems',
            type: 'Edm.String',
            collection: true,
            nullable: true,
          },
        },
      },
      'Test',
    );
    parser.configure({ options: {}, parserForType: (type) => EDM_PARSERS[type] });
    for (const method of ['serialize', 'encode'] as const) {
      expect(parser[method]({ scalar: undefined })).toEqual({});
      expect(() => parser[method]({ scalar: null })).toThrow(
        "Parameter 'scalar' does not allow null",
      );
      expect(() => parser[method]({ items: ['a', null] })).toThrow(
        "Parameter 'items' does not allow null elements",
      );
      expect(() => parser[method]({ nullableItems: null })).toThrow(
        "Collection parameter 'nullableItems' cannot be null",
      );
      expect(parser[method]({ items: [] })).toEqual({ items: [] });
    }
  });
});
