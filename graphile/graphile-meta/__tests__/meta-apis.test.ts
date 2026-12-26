import { buildSchema, defaultPreset } from 'graphile-build';
import { grafast } from 'postgraphile/grafast';

import { MetaSchemaPreset } from '../src';

describe('MetaApisPlugin', () => {
  const schema = buildSchema({ extends: [defaultPreset, MetaSchemaPreset] }, {
    pgRegistry: { pgCodecs: {}, pgResources: {}, pgRelations: {} },
  } as GraphileBuild.BuildInput);
  const source = '{ _meta { apis { name url kind tags } } }';

  it('uses the current request reader on the same schema', async () => {
    for (const name of ['storage', 'api']) {
      const apis = [{ name, url: `https://${name}.example.com/graphql`, kind: 'graphql', tags: ['module:files'] }];
      const readMetaApis = jest.fn().mockResolvedValue(apis);
      const result = await grafast({ schema, source, contextValue: { readMetaApis } });
      expect(result).toEqual({ data: { _meta: { apis } } });
      expect(readMetaApis).toHaveBeenCalledTimes(1);
    }
  });

  it('returns an empty list without a reader', async () => {
    expect(await grafast({ schema, source })).toEqual({ data: { _meta: { apis: [] } } });
  });

  it('does not read endpoints when apis is unselected', async () => {
    const readMetaApis = jest.fn();
    await grafast({ schema, source: '{ _meta { tables { name } } }', contextValue: { readMetaApis } });
    expect(readMetaApis).not.toHaveBeenCalled();
  });

  it('exposes a reader error instead of reporting an empty endpoint list', async () => {
    const readMetaApis = jest.fn().mockRejectedValue(new Error('routing reader unavailable'));
    expect(await grafast({ schema, source, contextValue: { readMetaApis } })).toMatchObject({
      errors: [{ message: 'routing reader unavailable', path: ['_meta', 'apis'] }]
    });
  });
});
