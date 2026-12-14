import { raw } from '../../resources/query';
import { EdmType, StructuredTypeFieldOptions } from '../../types';
import { EDM_PARSERS } from './edm';

const options = (extra: Partial<StructuredTypeFieldOptions> = {}): StructuredTypeFieldOptions =>
  ({ field: { type: 'Edm.String' }, ...extra }) as StructuredTypeFieldOptions;

describe('EDM_PARSERS', () => {
  describe('Edm.Guid', () => {
    const parser = EDM_PARSERS[EdmType.Guid];
    const guid = '0e6d5a3f-2e0c-4a2a-9c8f-1234567890ab';

    it('should deserialize a guid as is', () => {
      expect(parser.deserialize(guid, options())).toBe(guid);
    });

    it('should serialize a guid as is', () => {
      expect(parser.serialize(guid, options())).toBe(guid);
    });

    it('should encode a guid as a raw value', () => {
      expect(parser.encode(guid, options())).toEqual(raw(guid));
    });
  });

  describe('numeric types', () => {
    const types = [EdmType.Int16, EdmType.Int32, EdmType.Int64, EdmType.Byte, EdmType.SByte];

    types.forEach((type) => {
      it(`should deserialize a number for ${type}`, () => {
        expect(EDM_PARSERS[type].deserialize('42', options())).toBe(42);
      });

      it(`should serialize a number for ${type}`, () => {
        expect(EDM_PARSERS[type].serialize(42, options())).toBe(42);
      });
    });

    it('should map over an array', () => {
      expect(EDM_PARSERS[EdmType.Int32].deserialize(['1', '2'], options())).toEqual([1, 2]);
      expect(EDM_PARSERS[EdmType.Int32].serialize([1, 2], options())).toEqual([1, 2]);
    });
  });

  describe('Edm.String', () => {
    const parser = EDM_PARSERS[EdmType.String];

    it('should deserialize a value to a string', () => {
      expect(parser.deserialize(42, options())).toBe('42');
      expect(parser.deserialize('abc', options())).toBe('abc');
    });

    describe('Edm.Int64 exact values', () => {
      const parser = EDM_PARSERS[EdmType.Int64];
      const exact = ['9007199254740993', '9223372036854775807', '-9223372036854775808', '0'];
      const opts = options({ numericAsString: true, ieee754Compatible: true });

      it('should round trip exact Int64 strings through JSON and URL literals', () => {
        const parsed = parser.deserialize(exact, opts);
        expect(parsed).toEqual(exact);
        expect(JSON.stringify(parser.serialize(parsed, opts))).toBe(JSON.stringify(exact));
        expect(parser.encode(parsed, opts)).toEqual(exact.map((value) => raw(value)));
      });

      it('should serialize numeric and string inputs as strings with IEEE754 compatibility', () => {
        expect(
          parser.serialize([0, 42, -42, exact[0]], options({ ieee754Compatible: true })),
        ).toEqual(['0', '42', '-42', exact[0]]);
      });

      it('should preserve the default numeric representation', () => {
        expect(parser.deserialize('42', options())).toBe(42);
        expect(parser.serialize('42', options())).toBe(42);
        expect(parser.encode(42, options())).toBe(42);
        expect(parser.deserialize('42', options({ numericAsString: false }))).toBe(42);
      });

      it('should render string URL inputs without converting them through Number', () => {
        expect(parser.encode(exact[0], options())).toEqual(raw(exact[0]));
      });

      it('should preserve nullish values and stringify numeric zero in exact mode', () => {
        expect(parser.deserialize([null, undefined, 0], opts)).toEqual([null, undefined, '0']);
        expect(parser.serialize([null, undefined, 0], opts)).toEqual([null, undefined, '0']);
      });
    });

    it('should serialize a value to a string', () => {
      expect(parser.serialize(42, options())).toBe('42');
    });
  });

  describe('Edm.Boolean', () => {
    const parser = EDM_PARSERS[EdmType.Boolean];

    it('should deserialize to a boolean', () => {
      expect(parser.deserialize(true, options())).toBe(true);
      expect(parser.deserialize(false, options())).toBe(false);
    });

    it('should serialize to a boolean', () => {
      expect(parser.serialize(true, options())).toBe(true);
    });
  });

  describe('Edm.Date', () => {
    const parser = EDM_PARSERS[EdmType.Date];

    it('should deserialize a date string', () => {
      const result = parser.deserialize('2021-01-01', options());
      expect(result).toBeInstanceOf(Date);
      expect(result.toISOString()).toBe('2021-01-01T00:00:00.000Z');
    });

    it('should serialize a date to a date only string', () => {
      const result = parser.serialize(new Date('2021-01-01T10:20:30Z'), options());
      expect(result).toBe('2021-01-01');
    });

    it('should encode a date as a raw value', () => {
      const result = parser.encode(new Date('2021-01-01T10:20:30Z'), options());
      expect(result).toEqual(raw('2021-01-01'));
    });
  });

  describe('Edm.TimeOfDay', () => {
    const parser = EDM_PARSERS[EdmType.TimeOfDay];

    it('should deserialize a time string', () => {
      const result = parser.deserialize('10:20:30', options());
      expect(result).toBeInstanceOf(Date);
      expect(result.toISOString()).toBe('1970-01-01T10:20:30.000Z');
    });

    it('should serialize a date to a time only string', () => {
      const result = parser.serialize(new Date('1970-01-01T10:20:30Z'), options());
      expect(result).toBe('10:20:30.000');
    });
  });

  describe('Edm.DateTimeOffset', () => {
    const parser = EDM_PARSERS[EdmType.DateTimeOffset];

    it('should deserialize a date time string', () => {
      const result = parser.deserialize('2021-01-01T10:20:30Z', options());
      expect(result).toBeInstanceOf(Date);
      expect(result.toISOString()).toBe('2021-01-01T10:20:30.000Z');
    });

    it('should serialize a date to an ISO string', () => {
      const result = parser.serialize(new Date('2021-01-01T10:20:30Z'), options());
      expect(result).toBe('2021-01-01T10:20:30.000Z');
    });

    it('should encode a date as a raw value', () => {
      const result = parser.encode(new Date('2021-01-01T10:20:30Z'), options());
      expect(result).toEqual(raw('2021-01-01T10:20:30.000Z'));
    });
  });

  describe('Edm.Duration', () => {
    const parser = EDM_PARSERS[EdmType.Duration];

    it('should deserialize a duration string', () => {
      const result = parser.deserialize('PT1H', options());
      expect(result).toBeDefined();
    });

    it('should serialize a duration to a string', () => {
      const parsed = parser.deserialize('PT1H', options());
      const result = parser.serialize(parsed, options());
      expect(result).toBe('PT1H');
      expect(parser.encode(parsed, options())).toEqual(raw("duration'PT1H'"));
    });

    it('should round trip and encode a zero duration', () => {
      const parsed = parser.deserialize('PT0S', options());
      expect(parser.serialize(parsed, options())).toBe('PT0S');
      expect(parser.encode(parsed, options())).toEqual(raw("duration'PT0S'"));
    });
  });

  describe('Edm.Decimal', () => {
    const parser = EDM_PARSERS[EdmType.Decimal];

    it('should round trip exact decimal strings without applying lossy precision or scale', () => {
      const exact = [
        '12345678901234567890.12345678901234567890',
        '-0.000000000000000000123456789',
        '1.2300',
        '0',
      ];
      const opts = options({
        numericAsString: true,
        ieee754Compatible: true,
        field: { type: 'Edm.Decimal', precision: 38, scale: 'variable' },
      });
      const parsed = parser.deserialize(exact, opts);
      expect(parsed).toEqual(exact);
      expect(JSON.stringify(parser.serialize(parsed, opts))).toBe(JSON.stringify(exact));
      expect(parser.encode(parsed, opts)).toEqual(exact.map((value) => raw(value)));
      const rounded = options({
        ieee754Compatible: true,
        field: { type: 'Edm.Decimal', precision: 5, scale: 2 },
      });
      expect(parser.serialize(exact[0], rounded)).toBe(exact[0]);
      expect(parser.encode(exact[0], rounded)).toEqual(raw(exact[0]));
    });

    it('should serialize exact string inputs with IEEE754 compatibility even without opting in', () => {
      const value = '1234567890.12345678901234567890';
      expect(parser.serialize(value, options({ ieee754Compatible: true }))).toBe(value);
      expect(parser.encode(value, options())).toEqual(raw(value));
    });

    it('should preserve nullish values and stringify numeric zero in exact mode', () => {
      const opts = options({ numericAsString: true, ieee754Compatible: true });
      expect(parser.deserialize([null, undefined, 0], opts)).toEqual([null, undefined, '0']);
      expect(parser.serialize([null, undefined, 0], opts)).toEqual([null, undefined, '0']);
    });

    it('should deserialize a decimal string', () => {
      expect(parser.deserialize('1.5', options())).toBe(1.5);
    });

    it('should keep the number without ieee754Compatible', () => {
      expect(parser.serialize(1.5, options())).toBe(1.5);
    });

    it('should apply the precision and scale with ieee754Compatible', () => {
      const opts = options({
        ieee754Compatible: true,
        field: { type: 'Edm.Decimal', precision: 10, scale: 2 },
      });
      expect(parser.serialize(1.23456789012, opts)).toBe('1.23');
    });

    it('should apply the precision without a scale', () => {
      const opts = options({
        ieee754Compatible: true,
        field: { type: 'Edm.Decimal', precision: 5 },
      });
      expect(parser.serialize(1.23456789012, opts)).toBe('1.2346');
    });
  });

  describe('Edm.Double and Edm.Single', () => {
    [EdmType.Double, EdmType.Single].forEach((type) => {
      const parser = EDM_PARSERS[type];

      it(`should round trip all special floats through JSON and URL literals for ${type}`, () => {
        const values = [Infinity, -Infinity, NaN];
        const literals = ['INF', '-INF', 'NaN'];
        expect(parser.deserialize(literals, options())).toEqual(values);
        expect(JSON.stringify(parser.serialize(values, options()))).toBe('["INF","-INF","NaN"]');
        expect(parser.encode(values, options())).toEqual(literals.map((value) => raw(value)));
        expect(parser.serialize(1.5, options())).toBe(1.5);
        expect(parser.encode(-1.5, options())).toEqual(raw('-1.5'));
      });

      it(`should deserialize INF to Infinity for ${type}`, () => {
        expect(parser.deserialize('INF', options())).toBe(Infinity);
      });

      it(`should serialize Infinity to INF for ${type}`, () => {
        expect(parser.serialize(Infinity, options())).toBe('INF');
      });

      it(`should deserialize a number for ${type}`, () => {
        expect(parser.deserialize(1.5, options())).toBe(1.5);
      });

      it(`should encode Infinity as a raw value for ${type}`, () => {
        expect(parser.encode(Infinity, options())).toEqual(raw('INF'));
      });
    });
  });

  describe('Edm.Binary', () => {
    const parser = EDM_PARSERS[EdmType.Binary];

    it('should deserialize a base64 string into an array buffer', () => {
      const result = parser.deserialize('SGVsbG8=', options());
      expect(result).toBeInstanceOf(ArrayBuffer);
      expect(result.byteLength).toBe(5);
    });

    it('should serialize an array buffer into a base64 string', () => {
      const buffer = new Uint8Array([1, 2, 3, 4, 5]).buffer;
      expect(parser.serialize(buffer, options())).toBe('AQIDBAU=');
    });

    it('should encode an array buffer as a raw value', () => {
      const buffer = new Uint8Array([1, 2, 3, 4, 5]).buffer;
      expect(parser.encode(buffer, options())).toEqual(raw("binary'AQIDBAU='"));
    });

    it('should round trip base64url bytes through JSON and a typed URL literal', () => {
      const buffer = parser.deserialize('-_8=', options());
      expect(Array.from(new Uint8Array(buffer))).toEqual([251, 255]);
      expect(JSON.stringify(parser.serialize(buffer, options()))).toBe('"-_8="');
      expect(parser.encode(buffer, options())).toEqual(raw("binary'-_8='"));
    });
  });

  describe('encode with a raw value', () => {
    it('should return a raw value untouched', () => {
      const parser = EDM_PARSERS[EdmType.Guid];
      const value = raw('abc');
      expect(parser.encode(value, options())).toBe(value);
    });
  });
});
