import buildQuery, {
  alias,
  binary,
  Expand,
  type ExpandOptions,
  type Filter,
  OrderBy,
  type QueryOptions,
  raw,
  type Select,
  type Transform,
} from './builder';
import type { Person } from '../../trippin.config';

interface SomeEntity {
  Id?: number;
  SomeProp?: number;
  AnotherProp?: number;
  SomeNames?: string[];
  FooProp?: string;
  BarProp?: string;
  FooBarProp?: string;
  FizProp?: number;
  DateProp?: Date;
  foo?: string;
  bar?: string;
}

it('should return an empty string by default', () => {
  expect(buildQuery()).toEqual('');
});

describe('filter', () => {
  describe('comparison operators', () => {
    it('should handle basic filter without operator', () => {
      const filter: Filter<SomeEntity> = { SomeProp: 1 };
      const expected = '?$filter=SomeProp eq 1';
      const actual = buildQuery({ filter });
      expect(actual).toEqual(expected);
    });

    it('should handle filter with operator', () => {
      const filter: Filter<SomeEntity> = { SomeProp: { lt: 5 } };
      const expected = '?$filter=SomeProp lt 5';
      const actual = buildQuery({ filter });
      expect(actual).toEqual(expected);
    });

    it('should allow passing filter as string and use verbatim', () => {
      const filter: Filter<SomeEntity> = 'SomeProp eq 1 and AnotherProp eq 2';
      const expected = '?$filter=SomeProp eq 1 and AnotherProp eq 2';
      const actual = buildQuery({ filter });
      expect(actual).toEqual(expected);
    });

    it('should allow passing filter as an array of objects and strings', () => {
      const filter: Filter<SomeEntity> = [
        { SomeProp: 1 },
        { AnotherProp: 2 },
        "startswith(Name, 'R')",
      ];
      const expected = "?$filter=SomeProp eq 1 and AnotherProp eq 2 and startswith(Name, 'R')";
      const actual = buildQuery({ filter });
      expect(actual).toEqual(expected);
    });

    it('should allow "in" operator', () => {
      const filter: Filter<SomeEntity> = { SomeProp: { in: [1, 2, 3] } };
      const expected = '?$filter=SomeProp in (1,2,3)';
      const actual = buildQuery({ filter });
      expect(actual).toEqual(expected);
    });

    it('should allow "in" operator in combination with other conditions', () => {
      const filter: Filter<SomeEntity> = {
        SomeNames: {
          contains: 'Bob',
          in: ['Peter Newman', 'Bob Ross', 'Bobby Parker', 'Mike Bobson'],
        },
      };
      const expected =
        "?$filter=contains(SomeNames,'Bob') and SomeNames in ('Peter Newman','Bob Ross','Bobby Parker','Mike Bobson')";
      const actual = buildQuery({ filter });
      expect(actual).toEqual(expected);
    });

    it('allows "in" operator when using in an array', () => {
      const filter: Filter<SomeEntity> = [{ SomeProp: { in: [1, 2, 3] }, AnotherProp: 4 }];
      const expected = '?$filter=SomeProp in (1,2,3) and AnotherProp eq 4';
      const actual = buildQuery({ filter });
      expect(actual).toEqual(expected);
    });

    it('allows "in" operator in negated case', () => {
      const filter: Filter<SomeEntity> = { not: { SomeProp: { in: [1, 2, 3] } } };
      const expected = '?$filter=not (SomeProp in (1,2,3))';
      const actual = buildQuery({ filter });
      expect(actual).toEqual(expected);
    });

    it('should ignore/omit filter if set to undefined', () => {
      const filter: Filter<SomeEntity> = { IgnoreProp: undefined };
      const expected = '';
      const actual = buildQuery({ filter });
      expect(actual).toEqual(expected);
    });

    it('should check for null (and not be omitted/ignored)', () => {
      const filter: Filter<SomeEntity> = { SomeProp: null };
      const expected = '?$filter=SomeProp eq null';
      const actual = buildQuery({ filter });
      expect(actual).toEqual(expected);
    });

    it('should support nested properties', () => {
      const filter: Filter<SomeEntity> = { SomeProp: { Value: 1 } };
      const expected = '?$filter=SomeProp/Value eq 1';
      const actual = buildQuery({ filter });
      expect(actual).toEqual(expected);
    });

    it('should handle nested properties on the same property (explicit "and")', () => {
      const filter: Filter<SomeEntity> = {
        SomeProp: {
          and: {
            NestedProp1: 1,
            NestedProp2: 2,
          },
        },
      };
      const expected = '?$filter=(SomeProp/NestedProp1 eq 1 and SomeProp/NestedProp2 eq 2)';
      const actual = buildQuery({ filter });
      expect(actual).toEqual(expected);
    });
  });

  describe('logical operators', () => {
    it('should handle simple logical operators (not) as an object', () => {
      const filter: Filter<SomeEntity> = {
        and: [
          { not: { FooProp: { startswith: 'foo' } } },
          { not: { BarProp: { startswith: 'bar' } } },
          { FooBarProp: { startswith: 'foobar' } },
        ],
      };
      const expected =
        "?$filter=((not (startswith(FooProp,'foo'))) and (not (startswith(BarProp,'bar'))) and (startswith(FooBarProp,'foobar')))";
      const actual = buildQuery({ filter });
      expect(actual).toEqual(expected);
    });

    it('should handle logical operators (not) as an object', () => {
      const filter: Filter<SomeEntity> = {
        and: [
          {
            not: {
              FooProp: { startswith: 'foo' },
              BarProp: { startswith: 'bar' },
            },
          },
          { FooBarProp: { startswith: 'bar' } },
        ],
      };
      const expected =
        "?$filter=((not (startswith(FooProp,'foo') and startswith(BarProp,'bar'))) and (startswith(FooBarProp,'bar')))";
      const actual = buildQuery({ filter });
      expect(actual).toEqual(expected);
    });

    it('should handle simple logical operators (not) as an array', () => {
      const filter: Filter<SomeEntity> = {
        not: [
          { FooProp: { startswith: 'foo' } },
          { BarProp: { startswith: 'bar' } },
          { FizProp: { in: [1, 2, 3] } },
        ],
      };
      const expected =
        "?$filter=not ((startswith(FooProp,'foo')) and (startswith(BarProp,'bar')) and (FizProp in (1,2,3)))";
      const actual = buildQuery({ filter });
      expect(actual).toEqual(expected);
    });

    it('should handle logical operators (not) as an array', () => {
      const filter: Filter<SomeEntity> = {
        or: [
          {
            not: [
              { FooProp: { startswith: 'foo' } },
              { BarProp: { startswith: 'bar' } },
              { FizProp: { in: [1, 2, 3] } },
            ],
          },
        ],
      };
      const expected =
        "?$filter=((not ((startswith(FooProp,'foo')) and (startswith(BarProp,'bar')) and (FizProp in (1,2,3)))))";
      const actual = buildQuery({ filter });
      expect(actual).toEqual(expected);
    });

    it('should handle simple logical operators (and, or, etc) as an array', () => {
      const filter: Filter<SomeEntity> = { and: [{ SomeProp: 1 }, { AnotherProp: 2 }] };
      const expected = '?$filter=((SomeProp eq 1) and (AnotherProp eq 2))';
      const actual = buildQuery({ filter });
      expect(actual).toEqual(expected);
    });

    it('should handle simple logical operators (and, or, etc) as an object (no parens)', () => {
      const filter: Filter<SomeEntity> = { and: { SomeProp: 1, AnotherProp: 2 } };
      const expected = '?$filter=SomeProp eq 1 and AnotherProp eq 2';
      const actual = buildQuery({ filter });
      expect(actual).toEqual(expected);
    });

    it('should handle nested logical operators', () => {
      const filter: Filter<SomeEntity> = {
        and: [{ SomeProp: 1 }, { or: [{ AnotherProp: 2 }, { ThirdProp: 3 }] }],
      };
      const expected = '?$filter=((SomeProp eq 1) and (((AnotherProp eq 2) or (ThirdProp eq 3))))';
      const actual = buildQuery({ filter });
      expect(actual).toEqual(expected);
    });

    it('should handle logical operators with a single filter', () => {
      const filter: Filter<SomeEntity> = { and: [{ SomeProp: 1 }] };
      const expected = '?$filter=((SomeProp eq 1))';
      const actual = buildQuery({ filter });
      expect(actual).toEqual(expected);
    });

    it('should ignore implied logical operator with no filters', () => {
      const filter: Filter<SomeEntity> = [];
      const expected = '';
      const actual = buildQuery({ filter });
      expect(actual).toEqual(expected);
    });

    it('should ignore implied logical operator with undefined filters', () => {
      const filter: Filter<SomeEntity> = [undefined];
      const expected = '';
      const actual = buildQuery({ filter });
      expect(actual).toEqual(expected);
    });

    it('should ignore implied logical operator with null filters', () => {
      const filter: Filter<SomeEntity> = [null];
      const expected = '';
      const actual = buildQuery({ filter });
      expect(actual).toEqual(expected);
    });

    it('should ignore implied logical operator with empty object filters', () => {
      const filter: Filter<SomeEntity> = [{}];
      const expected = '';
      const actual = buildQuery({ filter });
      expect(actual).toEqual(expected);
    });

    it('should omit/ignore logical operators with no filters', () => {
      const filter: Filter<SomeEntity> = { and: [] };
      const expected = '';
      const actual = buildQuery({ filter });
      expect(actual).toEqual(expected);
    });

    it('should omit/ignore undefined filters', () => {
      const filter: Filter<SomeEntity> = { and: [undefined] };
      const expected = '';
      const actual = buildQuery({ filter });
      expect(actual).toEqual(expected);
    });

    it('should omit/ignore null filters', () => {
      const filter: Filter<SomeEntity> = { and: [null] };
      const expected = '';
      const actual = buildQuery({ filter });
      expect(actual).toEqual(expected);
    });

    it('should omit/ignore empty object filters', () => {
      const filter: Filter<SomeEntity> = { and: [{}] };
      const expected = '';
      const actual = buildQuery({ filter });
      expect(actual).toEqual(expected);
    });

    it('should handle implied logical operator on a single property', () => {
      const startDate = new Date(Date.UTC(2017, 0, 1));
      const endDate = new Date(Date.UTC(2017, 2, 1));
      const filter: Filter<SomeEntity> = { DateProp: { ge: startDate, le: endDate } };
      const expected =
        '?$filter=DateProp ge 2017-01-01T00:00:00.000Z and DateProp le 2017-03-01T00:00:00.000Z';
      const actual = buildQuery({ filter });
      expect(actual).toEqual(expected);
    });

    it('should handle implied logical operator on a single property using alises', () => {
      const start = alias(new Date(Date.UTC(2017, 0, 1)), 'start');
      const end = alias(new Date(Date.UTC(2017, 2, 1)), 'end');
      const filter: Filter<SomeEntity> = { DateProp: { ge: start, le: end } };
      let expected =
        '?$filter=DateProp ge @start and DateProp le @end&@start=2017-01-01T00:00:00.000Z&@end=2017-03-01T00:00:00.000Z';
      let actual = buildQuery({ filter, aliases: [start, end] });
      expect(actual).toEqual(expected);
      end.value = new Date(Date.UTC(2017, 5, 1));
      expected =
        '?$filter=DateProp ge @start and DateProp le @end&@start=2017-01-01T00:00:00.000Z&@end=2017-06-01T00:00:00.000Z';
      actual = buildQuery({ filter, aliases: [start, end] });
      expect(actual).toEqual(expected);
    });

    it('should handle nested logical operators', () => {
      const filter: Filter<SomeEntity> = {
        or: [
          { Prop1: 1 },
          {
            and: {
              Prop2: 2,
              Prop3: 3,
            },
          },
        ],
      };
      const expected = '?$filter=((Prop1 eq 1) or (Prop2 eq 2 and Prop3 eq 3))';
      const actual = buildQuery({ filter });
      expect(actual).toEqual(expected);
    });

    it('should handle nested properties using "/" selectors', () => {
      const filter: Filter<SomeEntity> = {
        Prop1: {
          NestedProp1: 1,
        },
        or: [
          {
            'Prop2/NestedProp2/DeeplyNestedProp2': 2,
            'Prop3/NestedProp3': { ne: null },
          },
          {
            'Prop4/NestedProp4/DeeplyNestedProp4': 4,
          },
        ],
      };
      const expected =
        '?$filter=Prop1/NestedProp1 eq 1 and ((Prop2/NestedProp2/DeeplyNestedProp2 eq 2 and Prop3/NestedProp3 ne null) or (Prop4/NestedProp4/DeeplyNestedProp4 eq 4))';
      const actual = buildQuery({ filter });
      expect(actual).toEqual(expected);
    });

    it('should handle nested properties using objects', () => {
      const filter: Filter<SomeEntity> = {
        Prop1: {
          NestedProp1: 1,
        },
        or: [
          {
            Prop2: {
              NestedProp2: {
                DeeplyNestedProp2: 2,
              },
            },
            Prop3: {
              NestedProp3: {
                ne: null,
              },
            },
          },
          {
            Prop4: {
              NestedProp4: {
                DeeplyNestedProp4: 4,
              },
            },
          },
        ],
      };
      const expected =
        '?$filter=Prop1/NestedProp1 eq 1 and ((Prop2/NestedProp2/DeeplyNestedProp2 eq 2 and Prop3/NestedProp3 ne null) or (Prop4/NestedProp4/DeeplyNestedProp4 eq 4))';
      const actual = buildQuery({ filter });
      expect(actual).toEqual(expected);
    });

    it('should handle more stuff jason stadler throws at it - not working', () => {
      const filter: Filter<SomeEntity> = {
        Prop1: {
          NestedProp1: 1,
        },
        Prop2: {
          or: [
            {
              'NestedProp2/DeeplyNestedProp2': 2,
              NestedProp3: { ne: null },
            },
            {
              'NestedProp4/DeeplyNestedProp4': 4,
            },
          ],
        },
      };
      const expected =
        '?$filter=Prop1/NestedProp1 eq 1 and (Prop2/NestedProp2/DeeplyNestedProp2 eq 2 and Prop2/NestedProp3 ne null) or (Prop2/NestedProp4/DeeplyNestedProp4 eq 4)';
      const actual = buildQuery({ filter });
      expect(actual).toEqual(expected);
    });

    it('should handle nested logical operators and nested properties using "/" selectors', () => {
      const filter: Filter<SomeEntity> = {
        Prop1: {
          NestedProp1: 1,
        },
        or: [
          {
            'Prop2/NestedProp2/DeeplyNestedProp2': 2,
            'Prop2/NestedProp3': { ne: null },
          },
          {
            'Prop4/NestedProp4/DeeplyNestedProp4': 4,
          },
        ],
      };
      const expected =
        '?$filter=Prop1/NestedProp1 eq 1 and ((Prop2/NestedProp2/DeeplyNestedProp2 eq 2 and Prop2/NestedProp3 ne null) or (Prop4/NestedProp4/DeeplyNestedProp4 eq 4))';
      const actual = buildQuery({ filter });
      expect(actual).toEqual(expected);
    });

    it('should handle nested logical operators and deeply nested properties on same property using objects (expanded)', () => {
      const filter: Filter<SomeEntity> = {
        Prop1: {
          NestedProp1: 1,
        },
        or: [
          {
            Prop2: {
              and: {
                NestedProp2: {
                  DeeplyNestedProp2: 2,
                },
                NestedProp3: {
                  ne: null,
                },
              },
            },
          },
          {
            Prop4: {
              NestedProp4: {
                DeeplyNestedProp4: 4,
              },
            },
          },
        ],
      };
      const expected =
        '?$filter=Prop1/NestedProp1 eq 1 and (((Prop2/NestedProp2/DeeplyNestedProp2 eq 2 and Prop2/NestedProp3 ne null)) or (Prop4/NestedProp4/DeeplyNestedProp4 eq 4))';
      const actual = buildQuery({ filter });
      expect(actual).toEqual(expected);
    });
  });

  describe('collection operators', () => {
    it('should generate empty collection operator with an empty object of filters', () => {
      const filter: Filter<SomeEntity> = {
        Tasks: {
          any: {},
        },
      };
      const expected = '?$filter=Tasks/any()';
      const actual = buildQuery({ filter });
      expect(actual).toEqual(expected);
    });

    it('should generate empty collection operator with an empty array of filters', () => {
      const filter: Filter<SomeEntity> = {
        Tasks: {
          any: [],
        },
      };
      const expected = '?$filter=Tasks/any()';
      const actual = buildQuery({ filter });
      expect(actual).toEqual(expected);
    });

    it('should ignore collection operator with null filters', () => {
      const filter: Filter<SomeEntity> = {
        Tasks: {
          any: null,
        },
      };
      const expected = '';
      const actual = buildQuery({ filter });
      expect(actual).toEqual(expected);
    });

    it('should handle collection operator with object as implied `and`', () => {
      const filter: Filter<SomeEntity> = {
        Tasks: {
          any: {
            AssignedGroupId: 1234,
            StatusId: 300,
          },
        },
      };
      const expected =
        '?$filter=Tasks/any(tasks:tasks/AssignedGroupId eq 1234 and tasks/StatusId eq 300)';
      const actual = buildQuery({ filter });
      expect(actual).toEqual(expected);
    });

    it('should handle collection operator with array of objects as implied `and`', () => {
      const filter: Filter<SomeEntity> = {
        Tasks: {
          any: [{ AssignedGroupId: 1234 }, { StatusId: 300 }],
        },
      };
      const expected =
        '?$filter=Tasks/any(tasks:tasks/AssignedGroupId eq 1234 and tasks/StatusId eq 300)';
      const actual = buildQuery({ filter });
      expect(actual).toEqual(expected);
    });

    it('should handle collection operator with nested collection operator', () => {
      const filter: Filter<SomeEntity> = {
        Tasks: {
          any: {
            SubTasks: {
              any: [{ AssignedGroupId: 1234 }, { StatusId: 300 }],
            },
          },
        },
      };
      const expected =
        '?$filter=Tasks/any(tasks:tasks/SubTasks/any(subtasks:subtasks/AssignedGroupId eq 1234 and subtasks/StatusId eq 300))';
      const actual = buildQuery({ filter });
      expect(actual).toEqual(expected);
    });

    it('should handle collection operator with nested collection operators', () => {
      const filter = {
        Tasks: {
          any: {
            SubTasks: {
              any: {
                AssignedGroupId: 1234,
                StatusId: 300,
              },
            },
            OtherTasks: {
              all: {
                StatusId: 122,
                AssignedGroupId: 2345,
              },
            },
          },
        },
      };
      const expected =
        '?$filter=Tasks/any(tasks:tasks/SubTasks/any(subtasks:subtasks/AssignedGroupId eq 1234 and subtasks/StatusId eq 300) and tasks/OtherTasks/all(othertasks:othertasks/StatusId eq 122 and othertasks/AssignedGroupId eq 2345))';
      const actual = buildQuery({ filter });
      expect(actual).toEqual(expected);
    });

    it('should handle collection operator with object specifying operator', () => {
      const filter = {
        Tasks: {
          any: {
            or: [{ AssignedGroupId: 1234 }, { StatusId: 300 }],
          },
        },
      };
      const expected =
        '?$filter=Tasks/any(tasks:((tasks/AssignedGroupId eq 1234) or (tasks/StatusId eq 300)))';
      const actual = buildQuery({ filter });
      expect(actual).toEqual(expected);
    });

    it('should handle collection operator with nested property', () => {
      const filter = {
        Tasks: {
          any: [
            {
              CreatedBy: {
                Name: 'Sean Lynch',
              },
              StatusId: 300,
            },
          ],
        },
      };
      const expected =
        "?$filter=Tasks/any(tasks:tasks/CreatedBy/Name eq 'Sean Lynch' and tasks/StatusId eq 300)";
      const actual = buildQuery({ filter });
      expect(actual).toEqual(expected);
    });

    it('should handle collection operator with a function', () => {
      const filter = {
        Tasks: {
          any: {
            'toupper(searchProp)': {
              contains: 'foo',
            },
          },
        },
      };
      const expected = "?$filter=Tasks/any(tasks:contains(toupper(tasks/searchProp),'foo'))";
      const actual = buildQuery({ filter });
      expect(actual).toEqual(expected);
    });

    it('should handle collection operator with a function indexof', () => {
      const filter = {
        Tasks: {
          any: {
            "indexof(toupper(searchProp),'foo')": {
              eq: -1,
            },
          },
        },
      };
      const expected = "?$filter=Tasks/any(tasks:indexof(toupper(tasks/searchProp),'foo') eq -1)";
      const actual = buildQuery({ filter });
      expect(actual).toEqual(expected);
    });
  });

  describe('data types', () => {
    it('should handle a number', () => {
      const filter = { NumberProp: 1 };
      const expected = '?$filter=NumberProp eq 1';
      const actual = buildQuery({ filter });
      expect(actual).toEqual(expected);
    });

    it('should handle a string', () => {
      const filter = { StringProp: '2' };
      const expected = "?$filter=StringProp eq '2'";
      const actual = buildQuery({ filter });
      expect(actual).toEqual(expected);
    });

    it("should escape the `'` character in strings", () => {
      const filter = { StringProp: "O'Dimm" };
      const expected = "?$filter=StringProp eq 'O''Dimm'";
      const actual = buildQuery({ filter, escape: true });
      expect(actual).toEqual(expected);
    });

    it("should double the `'` character in strings without percent-encoding", () => {
      const filter = { StringProp: "O'Dimm", Other: { contains: "it's" } };
      const expected = "?$filter=StringProp eq 'O''Dimm' and contains(Other,'it''s')";
      const actual = buildQuery({ filter });
      expect(actual).toEqual(expected);
    });

    it("should double the `'` character in string collection clauses", () => {
      const filter = { Tags: { any: "O'Dimm" } };
      const expected = "?$filter=Tags/any(tags: tags eq 'O''Dimm')";
      const actual = buildQuery({ filter });
      expect(actual).toEqual(expected);
    });

    it('should handle a boolean', () => {
      const filter = { BooleanProp: true };
      const expected = '?$filter=BooleanProp eq true';
      const actual = buildQuery({ filter });
      expect(actual).toEqual(expected);
    });

    it('should handle a Date', () => {
      const filter: Filter<SomeEntity> = { DateProp: new Date(Date.UTC(2017, 2, 30, 7, 30)) };
      const expected = '?$filter=DateProp eq 2017-03-30T07:30:00.000Z';
      const actual = buildQuery({ filter });
      expect(actual).toEqual(expected);
    });

    it('should handle GUID values', () => {
      const filter = {
        someProp: {
          eq: raw('cd5977c2-4a64-42de-b2fc-7fe4707c65cd'),
        },
      };
      const expected = '?$filter=someProp eq cd5977c2-4a64-42de-b2fc-7fe4707c65cd';
      const actual = buildQuery({ filter });
      expect(actual).toEqual(expected);
    });

    it('should handle GUID values with explicit eq ', () => {
      const filter = {
        someProp: raw('cd5977c2-4a64-42de-b2fc-7fe4707c65cd'),
      };
      const expected = '?$filter=someProp eq cd5977c2-4a64-42de-b2fc-7fe4707c65cd';
      const actual = buildQuery({ filter });
      expect(actual).toEqual(expected);
    });

    it('should handle GUID values with an in operator', () => {
      const filter = {
        someProp: {
          in: [
            raw('cd5977c2-4a64-42de-b2fc-7fe4707c65cd'),
            raw('cd5977c2-4a64-42de-b2fc-7fe4707c65ce'),
          ],
        },
      };
      const expected =
        '?$filter=someProp in (cd5977c2-4a64-42de-b2fc-7fe4707c65cd,cd5977c2-4a64-42de-b2fc-7fe4707c65ce)';
      const actual = buildQuery({ filter });
      expect(actual).toEqual(expected);
    });

    it('should handle raw values', () => {
      const filter = { someProp: { eq: raw('2018-03-30') } };
      const expected = '?$filter=someProp eq 2018-03-30';
      const actual = buildQuery({ filter });
      expect(actual).toEqual(expected);
    });

    it('should handle shorthand raw values', () => {
      const filter = { someProp: raw('2018-03-30') };
      const expected = '?$filter=someProp eq 2018-03-30';
      const actual = buildQuery({ filter });
      expect(actual).toEqual(expected);
    });

    it('should handle binary values', () => {
      const filter = {
        someProp: { eq: binary('YmluYXJ5RGF0YQ==') },
      };
      const expected = "?$filter=someProp eq binary'YmluYXJ5RGF0YQ=='";
      const actual = buildQuery({ filter });
      expect(actual).toEqual(expected);
    });

    it('should handle shorthand raw values', () => {
      const filter = {
        someProp: binary('YmluYXJ5RGF0YQ=='),
      };
      const expected = "?$filter=someProp eq binary'YmluYXJ5RGF0YQ=='";
      const actual = buildQuery({ filter });
      expect(actual).toEqual(expected);
    });
  });

  describe('functions', () => {
    it('should allow passing boolean functions as operators', () => {
      const filter = { Name: { contains: 'foo' } };
      const expected = "?$filter=contains(Name,'foo')";
      const actual = buildQuery({ filter });
      expect(actual).toEqual(expected);
    });

    it('should allow functions as part of the property name', () => {
      const filter = { 'length(Name)': { gt: 10 } };
      const expected = '?$filter=length(Name) gt 10';
      const actual = buildQuery({ filter });
      expect(actual).toEqual(expected);
    });

    it('should allow functions with multiple parameters as part of the property name', () => {
      const filter = { "indexof(Name, 'foo')": { eq: 3 } };
      const expected = "?$filter=indexof(Name, 'foo') eq 3";
      const actual = buildQuery({ filter });
      expect(actual).toEqual(expected);
    });

    it('should allow functions on nested properties', () => {
      const filter = { Department: { Name: { contains: 'foo' } } };
      const expected = "?$filter=contains(Department/Name,'foo')";
      const actual = buildQuery({ filter });
      expect(actual).toEqual(expected);
    });
  });
});

describe('search', () => {
  it('should handle basic search string', () => {
    const search = 'blue OR green';
    const expected = '?$search=blue OR green';
    const actual = buildQuery({ search });
    expect(actual).toEqual(expected);
  });
});

describe('transform', () => {
  it('simple aggregation as object', () => {
    const transform: Transform<{ Amount: number }> = {
      aggregate: {
        Amount: {
          with: 'sum',
          as: 'Total',
        },
      },
    };
    const expected = '?$apply=aggregate(Amount with sum as Total)';
    const actual = buildQuery({ transform });
    expect(actual).toEqual(expected);
  });

  it('multiple aggregations with different properties as object', () => {
    const transform: Transform<{ Id: number; Amount: number }>[] = [
      {
        aggregate: {
          Amount: {
            with: 'sum',
            as: 'Total',
          },
          Id: {
            with: 'countdistinct',
            as: 'Count',
          },
        },
      },
    ];
    const expected = '?$apply=aggregate(Amount with sum as Total,Id with countdistinct as Count)';
    const actual = buildQuery({ transform });
    expect(actual).toEqual(expected);
  });

  it('multiple aggregations with same property as array', () => {
    const transform: Transform<{ Amount: number }> = [
      {
        aggregate: [
          {
            Amount: {
              with: 'sum',
              as: 'Total',
            },
          },
          {
            Amount: {
              with: 'max',
              as: 'Max',
            },
          },
        ],
      },
    ];
    const expected = '?$apply=aggregate(Amount with sum as Total,Amount with max as Max)';
    const actual = buildQuery({ transform });
    expect(actual).toEqual(expected);
  });

  it('custom aggregation as string', () => {
    const transform: Transform<{ Forecast: number }> = {
      aggregate: 'Forecast',
    };
    const expected = '?$apply=aggregate(Forecast)';
    const actual = buildQuery({ transform });
    expect(actual).toEqual(expected);
  });

  it('multiple aggregations with same property as array', () => {
    const transform: Transform<{ Forecast: number; Amount: number }>[] = [
      {
        aggregate: [
          'Forecast',
          {
            Amount: {
              with: 'max',
              as: 'Max',
            },
          },
        ],
      },
    ];
    const expected = '?$apply=aggregate(Forecast,Amount with max as Max)';
    const actual = buildQuery({ transform });
    expect(actual).toEqual(expected);
  });

  it('simple filter', () => {
    const transform: Transform<SomeEntity>[] = [
      {
        filter: {
          PropName: 1,
        },
      },
    ];
    const expected = '?$apply=filter(PropName eq 1)';
    const actual = buildQuery({ transform });
    expect(actual).toEqual(expected);
  });

  it('should omit/ignore undefined filters', () => {
    const transform: Transform<SomeEntity> = { filter: undefined };
    const expected = '';
    const actual = buildQuery({ transform });
    expect(actual).toEqual(expected);
  });

  it('should omit/ignore null filters', () => {
    const transform: Transform<SomeEntity> = { filter: null };
    const expected = '';
    const actual = buildQuery({ transform });
    expect(actual).toEqual(expected);
  });

  it('should omit/ignore empty object filters', () => {
    const transform: Transform<SomeEntity> = { filter: {} };
    const expected = '';
    const actual = buildQuery({ transform });
    expect(actual).toEqual(expected);
  });

  it('simple groupby', () => {
    const transform: Transform<SomeEntity>[] = [
      {
        groupBy: {
          properties: ['SomeProp'],
        },
      },
    ];
    const expected = '?$apply=groupby((SomeProp))';
    const actual = buildQuery({ transform });
    expect(actual).toEqual(expected);
  });

  it('groupby with multiple columns', () => {
    const transform: Transform<SomeEntity>[] = [
      {
        groupBy: {
          properties: ['SomeProp', 'AnotherProp'],
        },
      },
    ];
    const expected = '?$apply=groupby((SomeProp,AnotherProp))';
    const actual = buildQuery({ transform });
    expect(actual).toEqual(expected);
  });

  it('groupby with aggregation', () => {
    const transform: Transform<SomeEntity>[] = [
      {
        groupBy: {
          properties: ['SomeProp'],
          transform: [
            {
              aggregate: {
                Id: {
                  with: 'countdistinct',
                  as: 'Total',
                },
              },
            },
          ],
        },
      },
    ];
    const expected = '?$apply=groupby((SomeProp),aggregate(Id with countdistinct as Total))';
    const actual = buildQuery({ transform });
    expect(actual).toEqual(expected);
  });

  it('group by with filter before as object', () => {
    const transform: Transform<SomeEntity> = {
      filter: {
        PropName: 1,
      },
      groupBy: {
        properties: ['SomeProp'],
        transform: {
          aggregate: {
            Id: {
              with: 'countdistinct',
              as: 'Total',
            },
          },
        },
      },
    };
    const expected =
      '?$apply=filter(PropName eq 1)/groupby((SomeProp),aggregate(Id with countdistinct as Total))';
    const actual = buildQuery({ transform });
    expect(actual).toEqual(expected);
  });

  it('group by with filter before and after as array', () => {
    const transform: Transform<SomeEntity>[] = [
      {
        filter: {
          PropName: 1,
        },
      },
      {
        groupBy: {
          properties: ['SomeProp'],
          transform: [
            {
              aggregate: {
                Id: {
                  with: 'countdistinct',
                  as: 'Total',
                },
              },
            },
          ],
        },
      },
      {
        filter: {
          Total: { ge: 5 },
        },
      },
    ];
    const expected =
      '?$apply=filter(PropName eq 1)/groupby((SomeProp),aggregate(Id with countdistinct as Total))/filter(Total ge 5)';
    const actual = buildQuery({ transform });
    expect(actual).toEqual(expected);
  });

  it('respect order of operations', () => {
    const transform: Transform<SomeEntity> = {
      filter: {
        PropName: 1,
      },
      aggregate: {
        Amount: {
          with: 'max',
          as: 'Max',
        },
      },
    };

    const expected = '?$apply=filter(PropName eq 1)/aggregate(Amount with max as Max)';
    const actual = buildQuery({ transform });
    expect(actual).toEqual(expected);
  });
});

describe('select', () => {
  it('should support passing an array of strings', () => {
    const select: Select<SomeEntity> = ['foo', 'bar'];
    const expected = '?$select=foo,bar';
    const actual = buildQuery({ select });
    expect(actual).toEqual(expected);
  });

  it('should support passing a string and use verbatim', () => {
    const select = 'foo,bar';
    const expected = '?$select=foo,bar';
    const actual = buildQuery({ select });
    expect(actual).toEqual(expected);
  });

  // TOOD: Support dot '.' and slash '/' smart expansion
});

describe('orderBy', () => {
  it('should support passing an array of strings', () => {
    const orderBy: OrderBy<SomeEntity> = ['foo', 'bar'];
    const expected = '?$orderby=foo,bar';
    const actual = buildQuery({ orderBy });
    expect(actual).toEqual(expected);
  });

  it('should support passing a string and use verbatim', () => {
    const orderBy: OrderBy<SomeEntity> = 'foo,bar';
    const expected = '?$orderby=foo,bar';
    const actual = buildQuery({ orderBy });
    expect(actual).toEqual(expected);
  });

  it('should support passing an array of fields', () => {
    type Bar = { foo: any; bar: any };
    const orderBy = ['foo', 'bar'] as OrderBy<Bar>;
    const expected = '?$orderby=foo,bar';
    const actual = buildQuery({ orderBy });
    expect(actual).toEqual(expected);
  });

  it('should support passing an array of [fields, order]', () => {
    type Bar = { foo: any; bar: any };
    const orderBy = [
      ['foo', 'asc'],
      ['bar', 'desc'],
    ] as OrderBy<Bar>;
    const expected = '?$orderby=foo asc,bar desc';
    const actual = buildQuery({ orderBy });
    expect(actual).toEqual(expected);
  });

  it('should support passing an object', () => {
    type Bar = { foo: { bar: any } };
    const orderBy = ['foo/bar'] as OrderBy<Bar>;
    const expected = '?$orderby=foo/bar';
    const actual = buildQuery({ orderBy });
    expect(actual).toEqual(expected);
  });

  it('should support passing an object of [fields, order]', () => {
    type Bar = { bar: any };
    const orderBy = [['bar', 'asc']] as OrderBy<Bar>;
    const expected = '?$orderby=bar asc';
    const actual = buildQuery({ orderBy });
    expect(actual).toEqual(expected);
  });

  it('should support ordering a nested property within an expand', () => {
    const query: ExpandOptions<{ Memberships: any }> = {
      expand: {
        Memberships: {
          orderBy: 'Group/Name',
        },
      },
    };
    const expected = '?$expand=Memberships($orderby=Group/Name)';
    const actual = buildQuery(query);
    expect(actual).toEqual(expected);
  });

  it('should support ordering multiple nested property within an expand', () => {
    const query: ExpandOptions<{ Memberships: any }> = {
      expand: {
        Memberships: {
          orderBy: ['Group/Name', 'Group/Description'],
        },
      },
    };
    const expected = '?$expand=Memberships($orderby=Group/Name,Group/Description)';
    const actual = buildQuery(query);
    expect(actual).toEqual(expected);
  });
});

describe('key', () => {
  it("should double the `'` character in string keys", () => {
    const key = "O'Neil";
    const expected = "('O''Neil')";
    const actual = buildQuery({ key });
    expect(actual).toEqual(expected);
  });

  it('should support key as simple value', () => {
    const key = 1;
    const expected = '(1)';
    const actual = buildQuery({ key });
    expect(actual).toEqual(expected);
  });

  it('should support key as object', () => {
    const key: QueryOptions<SomeEntity>['key'] = { Id: 1 };
    const expected = '(Id=1)';
    const actual = buildQuery({ key });
    expect(actual).toEqual(expected);
  });

  it('should support key as object with multiple keys', () => {
    const key = { OrderID: 1, ItemNo: 2 };
    const expected = '(OrderID=1,ItemNo=2)';
    const actual = buildQuery({ key });
    expect(actual).toEqual(expected);
  });

  it('should support key with filter', () => {
    const key = 1;
    const filter = { SomeProp: 123 };
    const expected = '(1)?$filter=SomeProp eq 123';
    const actual = buildQuery({ key, filter });
    expect(actual).toEqual(expected);
  });

  it('should support key with expand', () => {
    type Bar = { Foo: any };
    const key = 1;
    const expand: Expand<Bar> = ['Foo'];
    const expected = '(1)?$expand=Foo';
    const actual = buildQuery<Bar>({ key, expand });
    expect(actual).toEqual(expected);
  });

  it('should support key with GUID values', () => {
    const key = raw('cd5977c2-4a64-42de-b2fc-7fe4707c65cd');
    const expected = '(cd5977c2-4a64-42de-b2fc-7fe4707c65cd)';
    const actual = buildQuery({ key });
    expect(actual).toEqual(expected);
  });
});

describe('count', () => {
  it('should support include counts', () => {
    const count: QueryOptions<SomeEntity>['count'] = true;
    const expected = '?$count=true';
    const actual = buildQuery({ count });
    expect(actual).toEqual(expected);
  });

  it('should query for only count', () => {
    const count: QueryOptions<SomeEntity>['count'] = {};
    const expected = '/$count';
    const actual = buildQuery({ count });
    expect(actual).toEqual(expected);
  });

  it('should query for only count with filter', () => {
    const count: QueryOptions<SomeEntity>['count'] = { PropName: 1 };
    const expected = '/$count?$filter=PropName eq 1';
    const actual = buildQuery({ count });
    expect(actual).toEqual(expected);
  });

  it('should allow groupby when querying for only count', () => {
    const count = {};
    const transform: Transform<SomeEntity>[] = [
      {
        filter: {
          PropName: 1,
        },
        groupBy: {
          properties: ['SomeProp'],
          transform: [
            {
              aggregate: {
                Id: {
                  with: 'countdistinct',
                  as: 'Total',
                },
              },
            },
          ],
        },
      },
    ];
    const expected =
      '/$count?$apply=filter(PropName eq 1)/groupby((SomeProp),aggregate(Id with countdistinct as Total))';
    const actual = buildQuery({ count, transform });
    expect(actual).toEqual(expected);
  });
});

describe('pagination', () => {
  it('should support limiting (top)', () => {
    const top = 25;
    const expected = '?$top=25';
    const actual = buildQuery({ top });
    expect(actual).toEqual(expected);
  });

  it('should support top = 0', () => {
    const top = 0;
    const expected = '?$top=0';
    const actual = buildQuery({ top });
    expect(actual).toEqual(expected);
  });

  it('should support skipping', () => {
    const skip = 50;
    const expected = '?$skip=50';
    const actual = buildQuery({ skip });
    expect(actual).toEqual(expected);
  });

  it('should support skip = 0', () => {
    const skip = 0;
    const expected = '?$skip=0';
    const actual = buildQuery({ skip });
    expect(actual).toEqual(expected);
  });

  it('should support raw skip', () => {
    const skip = raw('@skip') as any;
    const expected = '?$skip=@skip';
    const actual = buildQuery({ skip });
    expect(actual).toEqual(expected);
  });

  it('should support skipping by token', () => {
    const skiptoken = 'Id: 1';
    const expected = '?$skiptoken=Id: 1';
    const actual = buildQuery({ skiptoken });
    expect(actual).toEqual(expected);
  });

  it('should support paginating (skip and limiting)', () => {
    const page = 3;
    const perPage = 25;
    const top = perPage;
    const skip = perPage * (page - 1);
    const expected = '?$top=25&$skip=50';
    const actual = buildQuery({ top, skip });
    expect(actual).toEqual(expected);
  });
});

describe('expand', () => {
  it('should support basic expansion', () => {
    const expand = 'Foo';
    const expected = '?$expand=Foo';
    const actual = buildQuery({ expand });
    expect(actual).toEqual(expected);
  });

  it('should support multiple expands as an array', () => {
    type Bar = { Foo: any; Bar: any };
    const expand: Expand<Bar> = ['Foo', 'Bar'];
    const expected = '?$expand=Foo,Bar';
    const actual = buildQuery<Bar>({ expand });
    expect(actual).toEqual(expected);
  });

  it('should allow nested expands with slash seperator', () => {
    const expand: Expand<SomeEntity> = 'Friends/Photos';
    const expected = '?$expand=Friends($expand=Photos)';
    const actual = buildQuery({ expand });
    expect(actual).toEqual(expected);
  });

  it('should support multiple nested expands with slash seperator as an array', () => {
    const expand: Expand<SomeEntity> = ['Foo/Bar/Baz', 'One/Two'];
    const expected = '?$expand=Foo($expand=Bar($expand=Baz)),One($expand=Two)';
    const actual = buildQuery({ expand });
    expect(actual).toEqual(expected);
  });

  it('should allow nested expands with objects', () => {
    const expand: Expand<Person> = { Friends: { expand: 'Photos' } };
    const expected = '?$expand=Friends($expand=Photos)';
    const actual = buildQuery({ expand });
    expect(actual).toEqual(expected);
  });

  it('should allow multiple expands with objects and orderBy', () => {
    const expand: Expand<Person & { Values: string[] }> = {
      Friends: {},
      Values: { orderBy: 'Two' },
    };
    const expected = '?$expand=Friends,Values($orderby=Two)';
    const actual = buildQuery({ expand });
    expect(actual).toEqual(expected);
  });

  it('should allow multiple expands with objects and top', () => {
    const expand: Expand<Person & { Values: string[] }> = { Friends: {}, Values: { top: 3 } };
    const expected = '?$expand=Friends,Values($top=3)';
    const actual = buildQuery({ expand });
    expect(actual).toEqual(expected);
  });

  it('should allow multiple nested expands with objects', () => {
    type Bar = { Friends: { Photos: any }; One: { Two: any } };
    const expand: Expand<Bar> = [{ Friends: { expand: 'Photos' } }, { One: { expand: 'Two' } }];
    const expected = '?$expand=Friends($expand=Photos),One($expand=Two)';
    const actual = buildQuery({ expand });
    expect(actual).toEqual(expected);
  });

  it('should allow multiple expands mixing objects and strings', () => {
    type Bar = { Friends: { Photos: any }; One: { Two: any } };
    const expand: Expand<Bar> = [{ Friends: { expand: 'Photos' } }, 'Foo/Bar/Baz'];
    const expected = '?$expand=Friends($expand=Photos),Foo($expand=Bar($expand=Baz))';
    const actual = buildQuery({ expand });
    expect(actual).toEqual(expected);
  });

  it('should allow expand with select', () => {
    const expand: Expand<Person> = { Friends: { select: 'FirstName' } };
    const expected = '?$expand=Friends($select=FirstName)';
    const actual = buildQuery({ expand });
    expect(actual).toEqual(expected);
  });

  it('should allow expand with top', () => {
    const expand: Expand<Person> = { Friends: { top: 10 } };
    const expected = '?$expand=Friends($top=10)';
    const actual = buildQuery({ expand });
    expect(actual).toEqual(expected);
  });

  it('should allow expand with select and top', () => {
    const expand: Expand<Person> = { Friends: { select: 'FirstName', top: 10 } };
    const expected = '?$expand=Friends($select=FirstName;$top=10)';
    const actual = buildQuery({ expand });
    expect(actual).toEqual(expected);
  });

  it('should allow expand with select as array and top', () => {
    const expand: Expand<Person> = {
      Friends: { select: ['FirstName', 'UserName', 'Age'], top: 10 },
    };
    const expected = '?$expand=Friends($select=FirstName,UserName,Age;$top=10)';
    const actual = buildQuery({ expand });
    expect(actual).toEqual(expected);
  });

  it('should allow expand with filter', () => {
    const expand: Expand<Person> = { Trips: { filter: { Name: 'Trip in US' } } };
    const expected = "?$expand=Trips($filter=Name eq 'Trip in US')";
    const actual = buildQuery({ expand });
    expect(actual).toEqual(expected);
  });

  it('should allow expand with orderby', () => {
    const expand: Expand<{ Products: any }> = { Products: { orderBy: 'ReleaseDate asc' } };
    const expected = '?$expand=Products($orderby=ReleaseDate asc)';
    const actual = buildQuery({ expand });
    expect(actual).toEqual(expected);
  });

  it('should allow expand with skip only', () => {
    const expand: Expand<{ Orders: any }> = { Orders: { skip: 2 } };
    const expected = '?$expand=Orders($skip=2)';
    const actual = buildQuery({ expand });
    expect(actual).toEqual(expected);
  });

  it('should allow expand with raw top and skip', () => {
    const expand: Expand<{ Orders: any }> = {
      Orders: { top: raw('@top') as any, skip: raw('@skip') as any },
    };
    const expected = '?$expand=Orders($top=@top;$skip=@skip)';
    const actual = buildQuery({ expand });
    expect(actual).toEqual(expected);
  });

  it('should allow expand with search and compute', () => {
    const expand: Expand<{ Orders: any }> = {
      Orders: { search: 'blue', compute: 'Price mul Qty as Total' },
    };
    const expected = '?$expand=Orders($search=blue;$compute=Price mul Qty as Total)';
    const actual = buildQuery({ expand });
    expect(actual).toEqual(expected);
  });
});

describe('action', () => {
  it('should support an action on a collection', () => {
    const action = 'Test';
    const expected = '/Test';
    const actual = buildQuery({ action });
    expect(actual).toEqual(expected);
  });

  it('should support an action on an entity', () => {
    const key = 1;
    const action = 'Test';
    const expected = '(1)/Test';
    const actual = buildQuery({ key, action });
    expect(actual).toEqual(expected);
  });
});

describe('function', () => {
  it('should support a function on a collection', () => {
    const func = 'Test';
    const expected = '/Test()';
    const actual = buildQuery({ func });
    expect(actual).toEqual(expected);
  });

  it('should support a function on an entity', () => {
    const key = 1;
    const func = 'Test';
    const expected = '(1)/Test()';
    const actual = buildQuery({ key, func });
    expect(actual).toEqual(expected);
  });

  it('should support a function on a collection with parameters', () => {
    const func = { Test: { One: 1, Two: 2 } };
    const expected = '/Test(One=1,Two=2)';
    const actual = buildQuery({ func });
    expect(actual).toEqual(expected);
  });

  it('should support a function on an entity with parameters', () => {
    const key = 1;
    const func = { Test: { One: 1, Two: 2 } };
    const expected = '(1)/Test(One=1,Two=2)';
    const actual = buildQuery({ key, func });
    expect(actual).toEqual(expected);
  });

  it('should support a function on a collection with a raw parameter', () => {
    const func = { Test: { SomeDate: raw('2018-08-01') } };
    const expected = '/Test(SomeDate=2018-08-01)';
    const actual = buildQuery({ func });
    expect(actual).toEqual(expected);
  });

  it('should support a function on a collection with an array/collection parameter of a simple type (number)', () => {
    const func = { Test: { SomeCollection: [1, 2, 3] } };
    const expected = '/Test(SomeCollection=[1,2,3])';
    const actual = buildQuery({ func });
    expect(actual).toEqual(expected);
  });

  it('should support a function on a collection with an array/collection parameter of a simple type (string)', () => {
    const func = { Test: { SomeCollection: ['One', 'Two', 'Three'] } };
    const expected = "/Test(SomeCollection=['One','Two','Three'])";
    const actual = buildQuery({ func });
    expect(actual).toEqual(expected);
  });

  it('should support a function on a collection with an array/collection parameter of a strings', () => {
    const someCollection = alias(['Sean', 'Jason'], 'SomeCollection');
    const func = {
      Test: { SomeCollection: someCollection },
    };
    const expected = "/Test(SomeCollection=@SomeCollection)?@SomeCollection=['Sean','Jason']";
    const actual = buildQuery({ func, aliases: [someCollection] });
    expect(actual).toEqual(expected);
  });

  it('should support a function on a collection with an array/collection parameter of a complex type', () => {
    const someCollection = alias(
      raw(JSON.stringify([{ Name: 'Sean' }, { Name: 'Jason' }])),
      'SomeCollection',
    );
    const func = {
      Test: { SomeCollection: someCollection },
    };
    const expected =
      '/Test(SomeCollection=@SomeCollection)?@SomeCollection=[{"Name":"Sean"},{"Name":"Jason"}]';
    const actual = buildQuery({ func, aliases: [someCollection] });
    expect(actual).toEqual(expected);
  });
});

describe('format', () => {
  it('should support format', () => {
    const format = 'json';
    const expected = '?$format=json';
    const actual = buildQuery({ format });
    expect(actual).toEqual(expected);
  });
});
