### Migrasi

Server MCP yang dibangun dengan package komunitas `@rekog/mcp-nest` berpindah ke `@nestjs/mcp` dengan perubahan yang sebagian besar mekanis: decorator tetap mempertahankan namanya, serta tools, resources, dan prompts tetap menjadi method dari class Anda. Halaman ini memetakan kedua API-nya, yaitu `McpModule.forRoot()` pada rilis 1.x dan `McpStrategy` pada 2.x, ke `@nestjs/mcp`.

#### Package

`@nestjs/mcp` dibangun di atas versi 2 dari MCP TypeScript SDK, yaitu `@modelcontextprotocol/server`. Ganti package berikut:

```bash
$ npm uninstall @rekog/mcp-nest @modelcontextprotocol/sdk
$ npm i --save @nestjs/mcp @modelcontextprotocol/server zod
```

Dari versi 2.x, hapus juga instalasi `@modelcontextprotocol/core` dan `@modelcontextprotocol/node`, `@rekog/mcp-nest-auth` jika Anda menggunakan server otorisasinya, serta `@nestjs/microservices` jika tidak ada bagian lain dalam aplikasi yang menggunakannya. Tipe yang sebelumnya Anda impor dari `@modelcontextprotocol/sdk`, seperti `CallToolResult`, kini berasal dari `@modelcontextprotocol/server`.

#### Module

Dari versi 1.x, `McpModule.forRoot()` tetap ada, dengan lebih sedikit opsi:

```typescript
@@filename(app.module)
// Before, with @rekog/mcp-nest 1.x
McpModule.forRoot({
  name: 'cat-store',
  version: '1.0.0',
  transport: [McpTransportType.STREAMABLE_HTTP],
  mcpEndpoint: 'mcp-operations',
  guards: [ApiKeyGuard],
}),

// After
McpModule.forRoot({
  name: 'cat-store',
  version: '1.0.0',
  path: 'mcp-operations',
  decorators: [UseGuards(ApiKeyGuard)],
}),
```

| `@rekog/mcp-nest` 1.x | `@nestjs/mcp` |
| --- | --- |
| `name`, `version` | Sama |
| `transport` | Streamable HTTP disajikan kecuali `path: false`; stdio disajikan oleh `McpStdioServer` (lihat [Transports](/mcp/transports#melalui-stdio)) |
| `mcpEndpoint`, `apiPrefix` | `path`, di bawah global prefix aplikasi |
| `guards` | `decorators: [UseGuards(...)]` |
| `streamableHttp` | Tidak ada yang perlu diatur: setiap request disajikan secara terpisah, dan `http.responseMode` membentuk jawaban untuk request 2026-07-28 |
| `forRootAsync()` | `forRootAsync()`, dengan `path`, `decorators`, dan `imports` di tingkat teratasnya |
| `forFeature()` | Satu server MCP per aplikasi |

Dari versi 2.x, strategy dan kode bootstrap-nya dihilangkan. `McpModule.forRoot()` menerima `name` dan `version` milik strategy, dan endpoint menjadi route dari aplikasi, disajikan oleh `app.listen()`:

```typescript
@@filename(main)
// Before, with @rekog/mcp-nest 2.x
const app = await NestFactory.create(AppModule);
mcp.setHttpAdapter(app.getHttpAdapter());
app.connectMicroservice({ strategy: mcp });
await app.startAllMicroservices();
await app.listen(3000);

// After
const app = await NestFactory.create(AppModule);
await app.listen(3000);
```

Class `@McpController()` menjadi provider `@Injectable()` biasa, didaftarkan di `providers` module alih-alih `controllers`, dan provider `MCP_STRATEGY` dihapus. Server stdio yang sebelumnya dijalankan oleh `NestFactory.createMicroservice()` kini disajikan dari application context dengan `McpStdioServer`, seperti yang ditunjukkan di [Transports](/mcp/transports#melalui-stdio).

#### Tools, resources, dan prompts

Decorator tetap mempertahankan namanya dan sebagian besar opsinya. Argumen method-nya yang berubah:

```typescript
@@filename(greeting.tool)
// Before, with @rekog/mcp-nest 1.x
@Tool({
  name: 'greeting-tool',
  description: 'Returns a greeting with progress updates',
  parameters: z.object({ name: z.string().default('World') }),
})
async sayHello({ name }, context: Context, request: Request) {
  await context.reportProgress({ progress: 50, total: 100 });
  return `Hello, ${name}, from ${request.headers['user-agent']}!`;
}

// After
@Tool({
  name: 'greeting-tool',
  description: 'Returns a greeting with progress updates',
  inputSchema: z.object({ name: z.string().default('World') }),
})
async sayHello({ name }: { name: string }, ctx: McpContext<Request>) {
  await ctx.reportProgress(50, 100);
  return `Hello, ${name}, from ${ctx.request?.headers['user-agent']}!`;
}
```

| `@rekog/mcp-nest` | `@nestjs/mcp` |
| --- | --- |
| `parameters` | `inputSchema` pada tool, `argsSchema` pada prompt |
| `outputSchema`, `annotations` | Sama |
| `(args, context, request)` di 1.x, `@Payload()` dan `@Ctx()` di 2.x | `(input, ctx)`: request berada di `ctx.request`, token yang terverifikasi di `ctx.authInfo` |
| `context.reportProgress({{ '{' }} progress, total {{ '}' }})` | `ctx.reportProgress(progress, total)` |
| `context.mcpServer.server.elicitInput()` | Kembalikan `inputRequired()`: lihat [meminta input dari pengguna](/mcp/primitives#context-pemanggilan) |
| `({{ '{' }} uri {{ '}' }})` pada resource | `ctx.uri`. Method resource template menerima variabel-variabelnya sebagai input |
| Hasil `{{ '{' }} content {{ '}' }}`, `{{ '{' }} contents {{ '}' }}`, dan `{{ '{' }} messages {{ '}' }}` | Dikembalikan apa adanya, atau kembalikan nilainya langsung dan biarkan module membangun hasilnya |
| `@Injectable({{ '{' }} scope: Scope.REQUEST {{ '}' }})` | Provider singleton: baca apa yang menjadi milik pemanggilan tersebut dari `ctx` |
| `McpRegistryService.registerTool()`, `strategy.registerTool()`, dan `removeTool()` | `McpRegistry.register()` dengan `host`, `{{ '{' }} replace: true {{ '}' }}` untuk menimpa, dan `unregister()`: lihat [mendaftarkan primitives saat runtime](/mcp/primitives#mendaftarkan-primitif-saat-runtime). Klien tidak diberi tahu mengenai perubahan tersebut |

Sebagai contoh, sebuah resource template:

```typescript
@@filename(greeting.resource)
// Before, with @rekog/mcp-nest 1.x
@ResourceTemplate({
  name: 'user-language',
  description: "Get a specific user's preferred language",
  mimeType: 'application/json',
  uriTemplate: 'mcp://users/{name}',
})
getUserLanguage({ uri, name }) {
  return {
    contents: [
      {
        uri,
        mimeType: 'application/json',
        text: JSON.stringify({ name, language: this.languages.of(name) }),
      },
    ],
  };
}

// After
@ResourceTemplate({
  name: 'user-language',
  description: "Get a specific user's preferred language",
  mimeType: 'application/json',
  uriTemplate: 'mcp://users/{name}',
})
getUserLanguage({ name }: { name: string }) {
  return { name, language: this.languages.of(name) };
}
```

Provider dengan scope request akan gagal saat startup dengan `@nestjs/mcp`: setiap request disajikan oleh instance singleton yang sama, dan apa yang berbeda di antara pemanggilan—request, token, dan klien—berada di dalam `ctx`.

#### Guard dan error

Guard, interceptor, pipe, dan filter tetap bekerja, dengan `McpExecutionContext.create(context)` sebagai pengganti `context.switchToRpc().getContext<McpContext>()`. Tipe context-nya adalah `'mcp'`, bukan `'rpc'`.

Error dari sebuah tool tetap sampai ke model sebagai hasil tool. `HttpException` meneruskan pesannya ke client, sedangkan pada 2.x diperlukan `RpcException`; error lainnya dijawab dengan `Internal server error`.

```typescript
// Before, with @rekog/mcp-nest 2.x
throw new RpcException('The address has no postcode');

// After
throw new BadRequestException('The address has no postcode');
```

#### Otorisasi

`@nestjs/mcp` adalah sebuah resource server, sesuai dengan yang diminta spesifikasi MCP dari sebuah server: token berasal dari penyedia identitas, dan module memverifikasinya (lihat [Otorisasi](/mcp/primitives#otorisasi)).

| `@rekog/mcp-nest` | `@nestjs/mcp` |
| --- | --- |
| `McpAuthModule`, server otorisasi bawaan | Penyedia identitas (Auth0, Keycloak, Entra ID, WorkOS, atau milik Anda sendiri) yang menerbitkan token, dan `auth` yang mengarah ke sana |
| `McpAuthJwtGuard` di `guards` | `auth.verifier` |
| `@ToolScopes(['orders:write'])` | `scopes: ['orders:write']` pada decorator. Tool dengan scope tetap tercantum bagi setiap client |
| `@ToolRoles(['admin'])` | Sebuah guard, atau kebijakan `@Can()` dengan `@nestjs/authorization` |
| `@PublicTool()`, `allowUnauthenticatedAccess` | Tidak didukung: dengan `auth`, setiap request memerlukan token |
| `ctx.getUser()` di 2.x | `ctx.authInfo`, atau `@CurrentUser()` dengan `@nestjs/authentication` |

#### Yang tidak tersedia

- **Transport HTTP+SSE** dari revisi protokol 2024-11-05 tidak dilayani. Client terhubung melalui Streamable HTTP, yaitu transport yang digunakan client saat ini.
- **Session** tidak disimpan: setiap request HTTP dilayani secara terpisah, sehingga server dapat berjalan di banyak instance. Client 2025 tidak dapat dimintai input di tengah panggilan melalui HTTP; panggilan berakhir dengan error tool.
- **Mendaftarkan tool saat runtime**, **beberapa server MCP dalam satu aplikasi**, dan **provider berlingkup request** tidak didukung di versi ini.
