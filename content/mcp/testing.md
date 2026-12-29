### Pengujian

Tools, resources, dan prompts adalah method dari provider, sehingga logikanya diuji seperti provider mana pun: panggil method tersebut. Hal yang ditambahkan MCP di sekitarnya—schema, guard, scope, dan bentuk hasilnya—diuji melalui klien MCP sungguhan, yang dihubungkan oleh `@nestjs/mcp/testing` ke aplikasi di dalam memori.

#### Unit test

Unit test memanggil method dengan argumen dan context yang dibutuhkannya:

```typescript
@@filename(orders/orders.tools.spec)
import type { McpContext } from '@nestjs/mcp';
import { OrdersService } from './orders.service.js';
import { OrdersTools } from './orders.tools.js';

describe('OrdersTools', () => {
  it('changes the delivery address', async () => {
    const orders = {
      changeAddress: vi
        .fn()
        .mockResolvedValue({
          id: 'ord_123',
          address: '12 Whisker Lane, Leeds',
          status: 'pending',
        }),
    };
    const tools = new OrdersTools(orders as unknown as OrdersService);
    const ctx = { authInfo: { clientId: 'support-desk' } } as McpContext;

    const result = await tools.changeAddress(
      { orderId: 'ord_123', address: '12 Whisker Lane, Leeds' },
      ctx,
    );

    expect(result).toEqual({
      orderId: 'ord_123',
      address: '12 Whisker Lane, Leeds',
      status: 'pending',
    });
    expect(orders.changeAddress).toHaveBeenCalledWith(
      'ord_123',
      '12 Whisker Lane, Leeds',
      'support-desk',
    );
  });
});
```

Pemanggilan langsung melewati semua hal yang ditambahkan oleh module: argumen tidak divalidasi, guard dan interceptor tidak berjalan, serta nilai kembalian tidak diubah menjadi hasil MCP. Klienlah yang menguji hal-hal tersebut.

#### Klien in-memory

`connectMcpClient()` menghubungkan klien dari SDK MCP resmi ke aplikasi, melalui handler yang sama dengan endpoint HTTP: pemeriksaan token, schema, serta setiap guard, interceptor, pipe, dan filter. Fungsi ini tidak menjalankan server HTTP. Klien berasal dari `@modelcontextprotocol/client`, sebuah dev dependency:

```bash
$ npm i --save-dev @modelcontextprotocol/client
```

API pesanan memerlukan token, sehingga pengujian mengganti verifier-nya dengan verifier yang mengenali beberapa token uji:

```typescript
@@filename(test/test-token.verifier)
import type { McpTokenVerifier } from '@nestjs/mcp';
import type { AuthInfo } from '@modelcontextprotocol/server';

const TOKENS: Record<
  string,
  { clientId: string; scopes: string[]; team?: string }
> = {
  'support-token': {
    clientId: 'support-desk',
    scopes: ['orders:read', 'orders:write'],
    team: 'support',
  },
  'warehouse-token': {
    clientId: 'warehouse',
    scopes: ['orders:read', 'orders:write'],
    team: 'warehouse',
  },
  'reader-token': { clientId: 'reporting', scopes: ['orders:read'] },
};

export class TestTokenVerifier implements McpTokenVerifier {
  async verifyAccessToken(token: string): Promise<AuthInfo | null> {
    const found = TOKENS[token];
    if (!found) {
      return null;
    }
    return {
      token,
      clientId: found.clientId,
      scopes: found.scopes,
      expiresAt: Math.floor(Date.now() / 1000) + 3600,
      resource: new URL('https://api.catstore.example/mcp'),
      extra: { team: found.team },
    };
  }
}
```

Seperti token sungguhan, token uji memerlukan `expiresAt` di masa mendatang dan `resource` milik server. Pengujian meng-override class verifier tersebut, lalu terhubung dengan sebuah token:

```typescript
@@filename(test/orders.e2e-spec)
import { Test, type TestingModule } from '@nestjs/testing';
import type { Client } from '@modelcontextprotocol/client';
import { connectMcpClient } from '@nestjs/mcp/testing';
import { AppModule } from '../src/app.module.js';
import { IdentityProviderTokenVerifier } from '../src/auth/identity-provider-token.verifier.js';
import { TestTokenVerifier } from './test-token.verifier.js';

describe('cat-store MCP server', () => {
  let moduleRef: TestingModule;
  let client: Client;

  beforeAll(async () => {
    moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(IdentityProviderTokenVerifier)
      .useClass(TestTokenVerifier)
      .compile();
    client = await connectMcpClient(moduleRef, { token: 'support-token' });
  });

  afterAll(async () => {
    await client.close();
    await moduleRef.close();
  });

  it('lists the tools', async () => {
    const { tools } = await client.listTools();
    expect(tools.map((tool) => tool.name)).toEqual(
      expect.arrayContaining(['find-order', 'change-address']),
    );
  });

  it('finds an order', async () => {
    const result = await client.callTool({
      name: 'find-order',
      arguments: { orderId: 'ord_123' },
    });
    expect(result.isError).toBeFalsy();
    expect(result.content).toEqual([
      { type: 'text', text: expect.stringContaining('ord_123') },
    ]);
  });
});
```

Klien tersebut adalah `Client` milik SDK sendiri: `listTools()`, `callTool()`, `readResource()`, `getPrompt()`, dan selebihnya adalah apa yang dipanggil oleh asisten.

#### Hasil dan error

Hal yang gagal di dalam sebuah tool merupakan hasil yang dibaca oleh model, bukan exception di dalam pengujian. `isError` dan teksnya menunjukkan apa yang disampaikan kepada model:

```typescript
@@filename(test/orders.e2e-spec)
it('tells the model about arguments the schema refuses', async () => {
  const result = await client.callTool({
    name: 'change-address',
    arguments: { orderId: 'ord_123', address: 'Leeds' },
  });
  expect(result.isError).toBe(true);
  expect(result.content).toEqual([
    { type: 'text', text: expect.stringContaining('Input validation error') },
  ]);
});

it('returns structured content, as the output schema describes it', async () => {
  const result = await client.callTool({
    name: 'change-address',
    arguments: { orderId: 'ord_123', address: '12 Whisker Lane, Leeds' },
  });
  expect(result.structuredContent).toEqual({
    orderId: 'ord_123',
    address: '12 Whisker Lane, Leeds',
    status: 'pending',
  });
});

it('answers a guard refusal with a tool error', async () => {
  const warehouse = await connectMcpClient(moduleRef, {
    token: 'warehouse-token',
  });
  try {
    const result = await warehouse.callTool({
      name: 'change-address',
      arguments: { orderId: 'ord_123', address: '12 Whisker Lane, Leeds' },
    });
    expect(result).toMatchObject({
      isError: true,
      content: [{ type: 'text', text: 'Forbidden resource' }],
    });
  } finally {
    await warehouse.close();
  }
});
```

Resources dan prompts menjawab dengan error JSON-RPC sebagai gantinya, yang akan dilempar oleh klien:

```typescript
@@filename(test/orders.e2e-spec)
it('reads an order', async () => {
  const { contents } = await client.readResource({ uri: 'orders://ord_123' });
  expect(JSON.parse((contents[0] as { text: string }).text)).toMatchObject({
    id: 'ord_123',
  });
});

it('knows no order that does not exist', async () => {
  await expect(
    client.readResource({ uri: 'orders://ord_404' }),
  ).rejects.toThrow();
});

it('drafts a reply', async () => {
  const { messages } = await client.getPrompt({
    name: 'draft-reply',
    arguments: { orderId: 'ord_123', tone: 'friendly' },
  });
  expect(messages[0].content).toMatchObject({
    type: 'text',
    text: expect.stringContaining('friendly'),
  });
});
```

#### Token dan scope

Hubungkan satu klien untuk setiap token yang dibutuhkan pengujian. Pemanggilan tanpa scope yang dideklarasikan oleh tool-nya akan gagal sebelum method berjalan, dengan error yang memberi tahu klien sungguhan untuk meminta akses lebih kepada pengguna. Klien tanpa token tidak dapat terhubung sama sekali:

```typescript
@@filename(test/orders.e2e-spec)
import {
  InsufficientScopeError,
  SdkHttpError,
} from '@modelcontextprotocol/client';

it('asks for orders:write to change an address', async () => {
  const reader = await connectMcpClient(moduleRef, { token: 'reader-token' });
  try {
    const error = await reader
      .callTool({
        name: 'change-address',
        arguments: { orderId: 'ord_123', address: '12 Whisker Lane, Leeds' },
      })
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(InsufficientScopeError);
    expect(error).toMatchObject({ requiredScope: 'orders:write' });
  } finally {
    await reader.close();
  }
});

it('refuses a client without a token', async () => {
  await expect(connectMcpClient(moduleRef)).rejects.toBeInstanceOf(
    SdkHttpError,
  );
});
```

#### Header dan revisi protokol

`headers` mengirimkan header request pada setiap request, yang dibaca guard dari `ctx.request.headers`, dalam huruf kecil. `era: 'legacy'` terhubung sebagai klien dengan revisi protokol 2025, untuk memeriksa bahwa server berfungsi untuk keduanya:

```typescript
@@filename(test/orders.e2e-spec)
it('serves clients of the 2025 revisions', async () => {
  const legacy = await connectMcpClient(moduleRef, {
    token: 'support-token',
    era: 'legacy',
  });
  try {
    expect(legacy.getProtocolEra()).toBe('legacy');
    expect(
      (
        await legacy.callTool({
          name: 'find-order',
          arguments: { orderId: 'ord_123' },
        })
      ).isError,
    ).toBeFalsy();
  } finally {
    await legacy.close();
  }
});
```

> info **Petunjuk** Klien in-memory dimulai di tempat route endpoint berakhir: middleware, dan guard yang diberikan dalam `decorators` milik module, tidak berjalan, dan `ctx.request` adalah objek biasa `{{ '{' }} method, url, headers {{ '}' }}`. Uji apa yang terjadi pada route melalui HTTP.

#### Semua primitif sekaligus

`McpRegistry` menyimpan apa yang ditemukan module saat startup. Sebuah pengujian dapat memastikan setiap tool mematuhi aturan Anda sendiri, seperti deskripsi yang dapat dipahami oleh model:

```typescript
@@filename(test/orders.e2e-spec)
import { McpRegistry } from '@nestjs/mcp';

it('describes every tool for the model', () => {
  for (const tool of moduleRef.get(McpRegistry).tools) {
    expect(
      tool.options.description?.length,
      `${tool.name} needs a description`,
    ).toBeGreaterThan(20);
  }
});
```

Registry diisi ketika aplikasi diinisialisasi, yang dilakukan oleh `connectMcpClient()`; tanpanya, panggil `moduleRef.init()` terlebih dahulu.

#### Melalui HTTP

Route itu sendiri, global prefix, middleware, CORS, dan pemeriksaan `Origin`, diuji melalui socket. Jalankan aplikasi pada port yang tersedia, lalu kirimkan request ke sana:

```typescript
@@filename(test/mcp-endpoint.e2e-spec)
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { AppModule } from '../src/app.module.js';

describe('MCP endpoint', () => {
  let app: INestApplication;
  let url: URL;

  const listTools = (headers: Record<string, string> = {}) =>
    fetch(url, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: 'application/json, text/event-stream',
        ...headers,
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
    });

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleRef.createNestApplication();
    await app.listen(0);
    url = new URL('/mcp', await app.getUrl());
  });

  afterAll(() => app.close());

  it('points a client without a token at the metadata', async () => {
    const response = await listTools();
    expect(response.status).toBe(401);
    expect(response.headers.get('www-authenticate')).toContain(
      'resource_metadata=',
    );
  });

  it('refuses a page from another site', async () => {
    const response = await listTools({ origin: 'https://elsewhere.example' });
    expect(response.status).toBe(403);
  });
});
```

#### Titik masuk stdio

Untuk menguji `stdio.ts` sebagaimana klien meluncurkannya, build aplikasi tersebut, lalu jalankan dengan transport stdio dari SDK:

```typescript
@@filename(test/stdio.e2e-spec)
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';

it('serves the tools over stdio', async () => {
  const client = new Client({ name: 'stdio-e2e', version: '1.0.0' });
  await client.connect(
    new StdioClientTransport({
      command: process.execPath,
      args: ['dist/stdio.js'],
    }),
  );
  try {
    const { tools } = await client.listTools();
    expect(tools.map((tool) => tool.name)).toContain('find-order');
  } finally {
    await client.close();
  }
});
```

Menutup klien akan menutup stdin milik proses, dan aplikasi akan berhenti, sebagaimana yang terjadi saat asisten keluar.
