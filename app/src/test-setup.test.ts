// The guard in test-setup.ts: a test cannot reach a real provider, and its own fetch stub still works.
describe('the fetch guard', () => {
  afterEach(() => vi.unstubAllGlobals());

  test.each(['http://localhost:11434/api/tags', 'http://127.0.0.1:11434/api/chat', 'https://api.anthropic.com/v1/messages'])(
    'a fetch to %s rejects, naming the host',
    async (url) => {
      await expect(fetch(url)).rejects.toThrow(new RegExp(`tried to reach a real provider \\(${new URL(url).host.replace('.', '\\.')}\\)`));
    },
  );

  test('a test that stubs fetch gets its stub, and the guard comes back after unstubAllGlobals', async () => {
    const mine = vi.fn(async () => new Response('mine'));
    vi.stubGlobal('fetch', mine);
    expect(await (await fetch('http://localhost:11434/api/tags')).text()).toBe('mine');
    expect(mine).toHaveBeenCalledTimes(1);
    vi.unstubAllGlobals();
    await expect(fetch('http://localhost:11434/api/tags')).rejects.toThrow(/real provider \(localhost:11434\)/);
  });
});
