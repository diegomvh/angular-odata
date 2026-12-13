import { transformations } from './syntax';

describe('Transformations', () => {
  it('should render skip', () => {
    expect(transformations.skip(2).render({})).toEqual('skip(2)');
  });

  it('should render top', () => {
    expect(transformations.top(2).render({})).toEqual('top(2)');
  });

  it('should render orderby', () => {
    expect(transformations.orderby('Amount desc').render({})).toEqual('orderby(Amount desc)');
  });
});
