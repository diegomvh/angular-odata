import { ODataCallableParser } from './callable';
import { EDM_PARSERS } from './edm';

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
});
