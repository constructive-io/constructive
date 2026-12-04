import { createGatewayEmbedder, llmConfigStore } from '../embedder';

it('sends intent to the gateway without changing the text or requiring it in the response', async () => {
  const fetchMock = jest.spyOn(globalThis, 'fetch').mockImplementation(async () =>
    new Response(JSON.stringify({ data: [{ embedding: [1, 2] }], usage: { prompt_tokens: 3 } }))
  );
  try {
    const embed = createGatewayEmbedder('http://gateway.test', 'default', 'ollama');
    await llmConfigStore.run({ identity: { databaseId: 'db-1' }, embeddingModel: 'tenant' }, async () => {
      await expect(embed('search text', 'column', 'query')).resolves.toEqual({
        embedding: [1, 2],
        model: 'column',
        promptTokens: 3
      });
      await embed('stored text', undefined, 'document');
      await embed('unspecified');
    });
    expect(fetchMock.mock.calls.map(([, init]) => JSON.parse(init?.body as string))).toEqual([
      { model: 'column', input: 'search text', intent: 'query' },
      { model: 'tenant', input: 'stored text', intent: 'document' },
      { model: 'tenant', input: 'unspecified' }
    ]);
  } finally {
    fetchMock.mockRestore();
  }
});
