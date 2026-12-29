### Primitif

Server MCP mengekspos tiga primitif: **tools**, tindakan yang dipanggil oleh model, **resources**, data yang dibaca oleh klien, dan **prompts**, templat yang dipilih oleh pengguna. Masing-masing merupakan method dari salah satu provider Anda, dengan sebuah decorator, dan berjalan melalui guard, interceptor, pipe, dan exception filter yang sama seperti route Anda.

#### Tools

Sebuah tool adalah method yang diberi decorator `@Tool()`. `inputSchema` mendeskripsikan argumennya: SDK mengiklankannya ke klien sebagai JSON Schema, dan memvalidasi setiap pemanggilan terhadapnya sebelum method dijalankan. Teks `.describe()` diterima oleh model, yang membacanya untuk mengisi argumen:

```typescript
@@filename(orders/orders.tools)
import { Injectable, NotFoundException } from '@nestjs/common';
import { Tool, type McpContext } from '@nestjs/mcp';
import * as z from 'zod';
import { OrdersService } from './orders.service.js';

@Injectable()
export class OrdersTools {
  constructor(private readonly orders: OrdersService) {}

  @Tool({
    name: 'find-order',
    description:
      'Find an order by its id, or the latest orders of a customer by email',
    inputSchema: z.object({
      orderId: z.string().optional().describe('The order id, such as ord_123'),
      email: z.email().optional().describe("The customer's email address"),
    }),
    annotations: { readOnlyHint: true },
  })
  async find({ orderId, email }: { orderId?: string; email?: string }) {
    const orders = orderId
      ? [await this.orders.findById(orderId)]
      : await this.orders.latestFor(email!);
    if (orders.length === 0 || !orders[0]) {
      throw new NotFoundException('No such order');
    }
    return orders;
  }

  @Tool({
    name: 'change-address',
    description:
      'Change the delivery address of an order that has not shipped yet',
    inputSchema: z.object({ orderId: z.string(), address: z.string().min(10) }),
    outputSchema: z.object({
      orderId: z.string(),
      address: z.string(),
      status: z.string(),
    }),
  })
  async changeAddress(
    { orderId, address }: { orderId: string; address: string },
    ctx: McpContext,
  ) {
    const order = await this.orders.changeAddress(
      orderId,
      address,
      ctx.authInfo?.clientId,
    );
    return { orderId: order.id, address: order.address, status: order.status };
  }
}
```

Daftarkan class tersebut sebagai provider, sama seperti yang lainnya:

```typescript
@@filename(orders/orders.module)
@Module({
  providers: [OrdersService, OrdersTools],
})
export class OrdersModule {}
```

Method ini dipanggil dengan argumen yang sudah divalidasi dan [context](/mcp/primitives#context-pemanggilan) pemanggilan tersebut. Nilai yang dikembalikannya menjadi hasil dari tool:

| Method mengembalikan | Klien menerima |
| --- | --- |
| Sebuah string | Satu blok teks |
| Nilai lain, dengan `outputSchema` | Nilai tersebut sebagai `structuredContent` (divalidasi terhadap schema), dan sebagai blok teks JSON |
| Nilai lain, tanpa schema tersebut | Sebuah blok teks JSON |
| Sebuah `CallToolResult` (`{{ '{' }} content, structuredContent?, isError? {{ '}' }}`) | Nilai tersebut apa adanya, untuk gambar, audio, resource yang disematkan, dan tautan |
| `undefined` | Hasil kosong |

Nama secara default menggunakan nama method (`find`); nama tool memiliki panjang 1 hingga 128 karakter dari `A-Z a-z 0-9 _ - .`, dan dua tool dengan nama yang sama akan gagal saat startup. `annotations` adalah petunjuk bagi klien, seperti `readOnlyHint: true`, yang memungkinkannya menjalankan tool tanpa meminta izin pengguna terlebih dahulu.

Untuk mengembalikan sesuatu selain teks, seperti gambar yang harus dilihat oleh model, kembalikan `CallToolResult` (dari `@modelcontextprotocol/server`) secara langsung:

```typescript
@@filename(orders/orders.tools)
@Tool({
  name: 'product-photo',
  description:
    'Show the photo of a product, to compare it with what the customer describes',
  inputSchema: z.object({
    sku: z.string().describe('The product SKU, such as SKU-1042'),
  }),
  annotations: { readOnlyHint: true },
})
async photo({ sku }: { sku: string }): Promise<CallToolResult> {
  const photo = await this.catalog.photo(sku);
  return {
    content: [
      {
        type: 'image',
        data: photo.toString('base64'),
        mimeType: 'image/jpeg',
      },
    ],
  };
}
```

> info **Petunjuk** Model memilih tool berdasarkan nama dan deskripsinya, serta mengisi argumen dari teks `.describe()` masing-masing, jadi tulislah untuk model: apa yang dilakukan tool dan kapan menggunakannya, apa arti setiap argumen, lengkap dengan contoh nilai. Sebutkan jika sebuah tool mengubah sesuatu.

#### Resources

Resource adalah data yang dibaca klien, lalu ditampilkan kepada pengguna atau diberikan kepada model. `@Resource()` melayani URI tetap, sedangkan `@ResourceTemplate()` melayani setiap URI yang cocok dengan templat [RFC 6570](https://datatracker.ietf.org/doc/html/rfc6570), yang variabelnya diterima oleh method:

```typescript
@@filename(orders/orders.tools)
@Resource({
  uri: 'catalog://products',
  description: 'Every product and its stock',
  mimeType: 'application/json',
})
catalog() {
  return this.catalog.all();
}

@ResourceTemplate({
  uriTemplate: 'orders://{orderId}',
  description: 'One order',
  mimeType: 'application/json',
})
async order({ orderId }: { orderId: string }) {
  const order = await this.orders.findById(orderId);
  if (!order) {
    throw new NotFoundException();
  }
  return order;
}
```

String dikirim sebagai teks dengan `mimeType` tersebut, `Uint8Array` atau `Buffer` sebagai binary blob, `ReadResourceResult` (`{{ '{' }} contents: [...] {{ '}' }}`) apa adanya, dan lainnya sebagai JSON. `NotFoundException` dijawab dengan error resource-not-found dari spesifikasi.

Resource cocok untuk konten yang dimuat klien ke dalam percakapan apa adanya: katalog, pesanan, kebijakan pengembalian. Klien menentukan kapan membacanya, sering kali saat pengguna melampirkannya. Untuk membiarkan model mencari sesuatu menggunakan argumen, berikan sebuah tool.

#### Prompts

Prompt adalah templat pesan yang dipilih pengguna di klien. Argumennya juga berupa schema, dan klien akan menanyakan masing-masing kepada pengguna:

```typescript
@@filename(orders/orders.tools)
@Prompt({
  name: 'draft-reply',
  description: 'Draft a reply to a customer about an order',
  argsSchema: z.object({
    orderId: z.string().describe('The order the customer wrote about'),
    tone: z.enum(['formal', 'friendly']).describe('How the reply sounds'),
  }),
})
async draftReply({
  orderId,
  tone,
}: {
  orderId: string;
  tone: 'formal' | 'friendly';
}) {
  const order = await this.orders.findById(orderId);
  return `Draft a ${tone} reply to the customer of order ${orderId}. The order: ${JSON.stringify(order)}`;
}
```

String berupa satu pesan pengguna; array pesan, atau `GetPromptResult` (`{{ '{' }} messages: [...] {{ '}' }}`), dikirim apa adanya.

Prompt juga dapat membuka percakapan dengan lebih dari satu pesan. Contoh ini melampirkan pesanan sebagai resource yang disematkan, lalu mengajukan pertanyaan:

```typescript
@@filename(orders/orders.tools)
@Prompt({
  name: 'review-complaint',
  description: 'Review a complaint about an order',
  argsSchema: z.object({
    orderId: z.string().describe('The order the complaint is about'),
  }),
})
async reviewComplaint({
  orderId,
}: {
  orderId: string;
}): Promise<PromptMessage[]> {
  const order = await this.orders.findById(orderId);
  return [
    {
      role: 'user',
      content: {
        type: 'resource',
        resource: {
          uri: `orders://${orderId}`,
          mimeType: 'application/json',
          text: JSON.stringify(order),
        },
      },
    },
    {
      role: 'user',
      content: {
        type: 'text',
        text: 'Is the complaint about this order justified? Answer in two sentences.',
      },
    },
  ];
}
```

`PromptMessage` adalah tipe dari `@modelcontextprotocol/server`.

#### Coba sekarang

Jalankan aplikasi, dan endpoint tersedia di `http://localhost:3000/mcp`. [MCP Inspector](https://modelcontextprotocol.io/docs/tools/inspector) menampilkan daftar dan memanggil semua yang diekspos oleh server:

```bash
$ npx @modelcontextprotocol/inspector
```

Pilih **Streamable HTTP**, masukkan URL, lalu **Connect**. Asisten yang terhubung ke server MCP jarak jauh menggunakan URL yang sama.

#### Context pemanggilan

Argumen kedua dari setiap method MCP adalah `McpContext`:

| Property | Keterangan |
| --- | --- |
| `kind`, `name`, `uri` | `'tool'`, `'resource'`, atau `'prompt'`; nama tool atau prompt, atau nama resource; URI yang sedang dibaca |
| `authInfo` | Token akses yang telah diverifikasi, dengan [otorisasi](/mcp/primitives#otorisasi): `clientId`, `scopes`, `expiresAt`, `extra` |
| `request` | Request dari platform HTTP (Express, Fastify, Node adapter), beserta header-nya dan apa pun yang ditetapkan oleh middleware di dalamnya; untuk klien pengujian dalam memori, berupa objek biasa `{{ '{' }} method, url, headers {{ '}' }}`; `undefined` melalui stdio |
| `requestInfo` | `Request` standar web yang dilayani oleh SDK |
| `transport`, `era` | `'http'` atau `'stdio'`; `'modern'` (revisi protokol 2026-07-28) atau `'legacy'` (revisi 2025) |
| `signal` | Sebuah `AbortSignal`, dibatalkan saat klien membatalkan pemanggilan atau terputus: teruskan ke `fetch()` dan basis data Anda |
| `reportProgress(progress, total?, message?)` | Mengirim notifikasi progres, saat klien memintanya |
| `server` | Request context milik SDK sendiri, untuk sisanya (`mcpReq.envelope`, `mcpReq.inputResponses`) |

```typescript
@Tool({
  name: 'export-orders',
  description: 'Export a month of orders as CSV',
})
async export(_input: unknown, ctx: McpContext) {
  const pages = await this.orders.pages();
  for (let page = 0; page < pages; page++) {
    ctx.signal.throwIfAborted();
    await this.orders.exportPage(page, { signal: ctx.signal });
    await ctx.reportProgress(page + 1, pages);
  }
  return 'Exported';
}
```

**Meminta input pengguna.** Tool yang membutuhkan konfirmasi pengguna, atau nilai yang belum tersedia, mengembalikan `inputRequired()` dari `@modelcontextprotocol/server`: klien akan bertanya kepada pengguna, lalu memanggil tool tersebut kembali dengan jawabannya, yang dibaca dan divalidasi oleh `acceptedContent()`:

```typescript
@Tool({
  name: 'cancel-order',
  description: 'Cancel an order',
  inputSchema: z.object({ orderId: z.string() }),
})
cancel({ orderId }: { orderId: string }, ctx: McpContext) {
  const Confirmation = z.object({ confirm: z.boolean() });
  const answer = acceptedContent(
    ctx.server.mcpReq.inputResponses,
    'confirm',
    Confirmation,
  );
  if (!answer) {
    return inputRequired({
      inputRequests: {
        confirm: inputRequired.elicit({
          message: `Cancel order ${orderId}?`,
          requestedSchema: Confirmation,
        }),
      },
    });
  }
  return answer.confirm ? this.orders.cancel(orderId) : 'Kept the order';
}
```

> warning **Peringatan** Melalui HTTP, hal ini berfungsi dengan klien dari revisi 2026-07-28. Klien dari revisi 2025 ditanyai melalui request dari server, yang membutuhkan sesi, dan endpoint tidak menyimpannya: pemanggilan berakhir dengan error tool. Melalui stdio, keduanya berfungsi.

#### Guard, interceptor, pipe, dan filter

Setiap pemanggilan berjalan melalui enhancer Nest, yang terikat pada class, pada method, atau secara global, sama seperti pada route. Tipe execution context-nya adalah `'mcp'`, dan `McpExecutionContext` membaca pemanggilan tersebut, seperti halnya `GqlExecutionContext` untuk resolver GraphQL. Hanya tim dukungan yang boleh mengubah pesanan:

```typescript
@@filename(orders/support-team.guard)
import {
  Injectable,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import { McpExecutionContext } from '@nestjs/mcp';

@Injectable()
export class SupportTeamGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const mcp = McpExecutionContext.create(context);
    return mcp.getAuthInfo()?.extra?.team === 'support';
  }
}
```

```typescript
@@filename(orders/orders.tools)
@Tool({ name: 'change-address', ... })
@UseGuards(SupportTeamGuard)
async changeAddress(...) {}
```

`McpExecutionContext.create(context)` memiliki `getInput()` (argumen), `getContext()` (`McpContext`), `getKind()`, `getName()`, `getRequest()`, dan `getAuthInfo()`. Interceptor melihat nilai kembalian method sebelum menjadi hasil, dan dapat mengukur waktu, mencatat log, atau mengubahnya. Pipe melihat input sebagai `body` pemanggilan, sehingga `ValidationPipe({{ '{' }} transform: true {{ '}' }})` global memvalidasi class DTO yang Anda gunakan untuk mengetik input, seperti pada route. Decorator parameter kustom yang dibuat dengan `createParamDecorator()` bekerja setelah input dan context, seperti pada resolver GraphQL: `add(input, ctx, @CurrentUser() user)`.

Interceptor bekerja dengan cara yang sama. Contoh ini mencatat berapa lama setiap pemanggilan berlangsung, beserta jenis dan namanya:

```typescript
@@filename(orders/call-logging.interceptor)
import {
  Injectable,
  Logger,
  type CallHandler,
  type ExecutionContext,
  type NestInterceptor,
} from '@nestjs/common';
import { McpExecutionContext } from '@nestjs/mcp';
import { tap, type Observable } from 'rxjs';

@Injectable()
export class CallLoggingInterceptor implements NestInterceptor {
  private readonly logger = new Logger('MCP');

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const mcp = McpExecutionContext.create(context);
    const started = performance.now();
    return next
      .handle()
      .pipe(
        tap(() =>
          this.logger.log(
            `${mcp.getKind()} ${mcp.getName()} took ${Math.round(performance.now() - started)} ms`,
          ),
        ),
      );
  }
}
```

`@UseInterceptors(CallLoggingInterceptor)` pada class `OrdersTools` mencatat log setiap tool, resource, dan prompt dari class tersebut.

> warning **Peringatan** Guard, interceptor, dan filter global (`app.useGlobalGuards()`, `APP_GUARD`) juga berjalan pada pemanggilan MCP, seperti pada resolver GraphQL, serta pada request HTTP yang membawanya. Enhancer yang ditulis untuk route HTTP yang membaca `context.switchToHttp().getRequest()` sebaiknya memeriksa `context.getType() === 'http'` terlebih dahulu.

#### Error

Apa yang dilempar oleh sebuah tool menjadi hasil dengan `isError: true`, yang dibaca oleh model dan dapat dipulihkan: pesan dari sebuah `HttpException` (`BadRequestException('The address has no postcode')`), dan `Internal server error` untuk error lainnya, yang dicatat log-nya oleh exception handler Nest dan pesannya tidak pernah sampai ke klien. Resource dan prompt menjawab dengan error JSON-RPC: `NotFoundException` sebagai resource-not-found, `BadRequestException` sebagai invalid params, `HttpException` lain sebagai internal error yang membawa pesan dan statusnya. Exception filter dapat menjawab sebagai gantinya: apa yang dikembalikannya menjadi hasil, dan `ProtocolError` (dari `@modelcontextprotocol/server`) yang dilemparnya menjadi error JSON-RPC.

```typescript
@Catch(PaymentProviderError)
export class PaymentProviderFilter implements ExceptionFilter {
  catch(exception: PaymentProviderError, host: ArgumentsHost) {
    if (host.getType<McpContextType>() !== 'mcp') {
      throw exception;
    }
    return {
      content: [
        {
          type: 'text',
          text: 'Payments are down; try again in a few minutes.',
        },
      ],
      isError: true,
    };
  }
}
```

#### Otorisasi

Server MCP untuk API pesanan menjawab pertanyaan tentang pelanggan, sehingga memerlukan pengguna yang sudah masuk. Di MCP, server adalah **resource server** OAuth 2.1: klien mendapatkan token akses dari penyedia identitas toko (Auth0, Keycloak, Entra ID, WorkOS, atau milik Anda sendiri), dan mengirimkannya di setiap request. Server memverifikasinya, dan tidak pernah menerbitkan token. Konfigurasikan `auth`:

```typescript
@@filename(app.module)
McpModule.forRoot({
  name: 'cat-store',
  version: '1.0.0',
  auth: {
    verifier: IdentityProviderTokenVerifier,
    resource: 'https://api.catstore.example/mcp',
    authorizationServers: ['https://auth.catstore.example'],
    scopesSupported: ['orders:read'],
  },
}),
```

- `resource` adalah URL kanonis dari server MCP. Klien meminta token kepada penyedia identitas untuk URL ini, dan server hanya menerima token yang diterbitkan untuknya (audience-nya), sebagaimana disyaratkan oleh spesifikasi.
- `authorizationServers` adalah penerbit (issuer) yang tokennya diterima. Module menyajikannya, bersama `scopesSupported`, sebagai [protected resource metadata](https://datatracker.ietf.org/doc/html/rfc9728) (RFC 9728) di `/.well-known/oauth-protected-resource/mcp`, tempat klien menemukan cara untuk masuk.
- Request tanpa token yang valid mendapatkan 401 dengan challenge `WWW-Authenticate: Bearer` yang mengarah ke metadata tersebut. Challenge itulah yang memulai proses masuk klien.

**Verifier** menentukan token mana yang valid. Ini adalah class Anda sendiri dengan `verifyAccessToken(token)`, yang mengembalikan `AuthInfo` token tersebut, atau `null` untuk menolaknya. Nest membuat instance-nya, sehingga dapat menyuntikkan apa yang dibutuhkannya. Untuk token akses JWT, `JwtVerifier` dari `@nestjs/authentication` memeriksa tanda tangan terhadap kunci penyedia identitas, issuer, audience, dan masa kedaluwarsanya:

```typescript
@@filename(auth/identity-provider-token.verifier)
import { Injectable } from '@nestjs/common';
import { JwtVerifier } from '@nestjs/authentication';
import type { McpTokenVerifier } from '@nestjs/mcp';
import type { AuthInfo } from '@modelcontextprotocol/server';

const RESOURCE = 'https://api.catstore.example/mcp';

@Injectable()
export class IdentityProviderTokenVerifier implements McpTokenVerifier {
  private readonly jwt = new JwtVerifier({
    jwks: 'https://auth.catstore.example/.well-known/jwks.json',
    issuer: 'https://auth.catstore.example',
    audience: RESOURCE,
    type: 'at+jwt',
  });

  async verifyAccessToken(token: string): Promise<AuthInfo> {
    // A bad signature, an expired token or another audience throws a JwtError: answered with 401.
    const claims = await this.jwt.verify(token);
    return {
      token,
      clientId: String(claims.client_id ?? claims.sub),
      scopes: typeof claims.scope === 'string' ? claims.scope.split(' ') : [],
      expiresAt: claims.exp,
      resource: new URL(RESOURCE),
      extra: { team: claims.team },
    };
  }
}
```

Error dengan `status: 401` (`JwtError`, `UnauthorizedException`) menolak token; error lainnya (kunci tidak dapat diambil) dijawab dengan 500. Token opaque melalui endpoint introspeksi penyedia identitas Anda sebagai gantinya, di balik method yang sama.

Untuk token opaque, verifier bertanya kepada endpoint introspeksi penyedia identitas ([RFC 7662](https://datatracker.ietf.org/doc/html/rfc7662)) sebagai gantinya:

```typescript
@@filename(auth/introspection-token.verifier)
import { Injectable } from '@nestjs/common';
import type { McpTokenVerifier } from '@nestjs/mcp';
import type { AuthInfo } from '@modelcontextprotocol/server';

const RESOURCE = 'https://api.catstore.example/mcp';

@Injectable()
export class IntrospectionTokenVerifier implements McpTokenVerifier {
  async verifyAccessToken(token: string): Promise<AuthInfo | null> {
    const credentials = btoa(
      `${process.env.INTROSPECTION_CLIENT_ID}:${process.env.INTROSPECTION_CLIENT_SECRET}`,
    );
    const response = await fetch(
      'https://auth.catstore.example/oauth/introspect',
      {
        method: 'POST',
        headers: {
          'content-type': 'application/x-www-form-urlencoded',
          authorization: `Basic ${credentials}`,
        },
        body: new URLSearchParams({ token }),
      },
    );
    if (!response.ok) {
      // No verdict on the token: answered with 500.
      throw new Error(`Token introspection failed with ${response.status}`);
    }
    const claims = (await response.json()) as {
      active: boolean;
      aud?: string | string[];
      client_id: string;
      scope?: string;
      exp: number;
    };
    if (!claims.active || ![claims.aud].flat().includes(RESOURCE)) {
      return null; // Answered with 401.
    }
    return {
      token,
      clientId: claims.client_id,
      scopes: claims.scope ? claims.scope.split(' ') : [],
      expiresAt: claims.exp,
      resource: new URL(RESOURCE),
    };
  }
}
```

Verifier mana pun yang Anda tulis, module memeriksa dua hal dalam nilai yang dikembalikannya: `resource` harus berupa URL `auth.resource`, dan `expiresAt` harus ditetapkan serta berada di masa mendatang. Token yang gagal pada salah satunya akan ditolak dengan 401.

**Scopes.** `scopes` pada tool, resource, atau prompt menyebutkan apa yang harus dibawa oleh token untuknya. Pemanggilan tanpa scope tersebut dijawab, sebelum method dijalankan, dengan 403 dan scope yang kurang di dalam challenge, lalu klien meminta pengguna untuk memberikannya (step-up authorization). `requiredScopes` di dalam `auth` mewajibkan scope pada setiap request:

```typescript
@Tool({ name: 'change-address', ..., scopes: ['orders:write'] })
```

Mendeklarasikan `scopes` tanpa `auth` akan gagal saat startup, karena tidak ada yang memeriksanya. Token tersebut adalah `ctx.authInfo` di dalam method, dan `McpExecutionContext.create(context).getAuthInfo()` di dalam guard, untuk keputusan yang tidak dapat diungkapkan oleh scope.

**Dengan `@nestjs/authentication` dan `@nestjs/authorization`.** Guard globalnya berjalan pada setiap pemanggilan MCP. Guard autentikasi mengautentikasi pemanggilan dengan provider Anda, dari request HTTP tempat ia datang: sebuah `JwtBearerProvider` yang menerima token penyedia identitas akan menerima token milik klien MCP. `@CurrentUser()` dan `AuthenticationContext` kemudian berfungsi di dalam tool, dan kebijakan `@Can()` memutuskan setiap pemanggilan:

```typescript
@@filename(orders/orders.tools)
@Tool({
  name: 'refund',
  description: 'Refund an order',
  inputSchema: z.object({ orderId: z.string() }),
})
@Can(OrderPolicy, 'refund')
refund(
  { orderId }: { orderId: string },
  ctx: McpContext,
  @CurrentUser() agent: Agent,
) {
  return this.orders.refund(orderId, agent);
}
```

Kecualikan route endpoint dari guard autentikasi dengan `decorators: [Public()]`, dan biarkan `auth` menjawab request yang tidak terautentikasi: challenge milik guard itu sendiri tidak mengarahkan klien MCP ke metadata. Penolakan pada sebuah pemanggilan adalah error tool, `Unauthorized` atau `Forbidden`, dan tool yang tidak mendeklarasikan `@Can()` akan ditolak, sama seperti route. Melalui stdio tidak ada request, sehingga pemanggilan bersifat anonim kecuali provider Anda sendiri mengautentikasinya dari environment.

> info **Petunjuk** Ini memerlukan `@nestjs/authentication` 0.1.3 dan `@nestjs/authorization` 0.1.1 atau lebih baru, versi pertama yang mengenali pemanggilan MCP (tipe context `'mcp'`). Dengan versi yang lebih lama, guard global tidak menemukan kredensial pada pemanggilan: tandai provider tool Anda dengan `@Public()`.

#### Visibilitas per-request

`scopes` menjaga agar sebuah tool tetap tercantum dalam daftar dan menantang pemanggilannya, yang cocok untuk klien yang dapat meminta izin lebih kepada pengguna. Terkadang sebuah tool seharusnya tidak ada sama sekali untuk suatu request: misalnya berada di balik feature flag, milik tenant lain, atau klien tidak akan pernah diberi scope-nya. Toko ini merilis `refund` ke beberapa agen dukungan terlebih dahulu. `filter` memilih primitif yang dilayani untuk setiap request, sebelum server-nya mendaftarkannya:

```typescript
@@filename(app.module)
McpModule.forRootAsync({
  imports: [FlagsModule],
  inject: [FlagsService],
  useFactory: (flags: FlagsService) => ({
    name: 'cat-store',
    version: '1.0.0',
    filter: async ({ tools }, { authInfo }) => {
      const refunds = await flags.isEnabled('refunds', authInfo?.clientId);
      return {
        tools: tools.filter((tool) => tool.name !== 'refund' || refunds),
      };
    },
  }),
}),
```

- Fungsi ini menerima setiap primitif yang dideklarasikan aplikasi, sebagai `tools`, `resources`, `resourceTemplates`, dan `prompts`, lalu mengembalikan subset dari masing-masing. Daftar yang dilewatkan akan mempertahankan semua primitif dari jenisnya. Argumen kedua adalah tujuan dibangunnya server tersebut: `transport`, `era`, `authInfo` (dengan `auth`), dan `request`, yaitu request dari platform HTTP.
- Primitif yang tidak disertakan tidak akan tercantum maupun dapat dipanggil: pemanggilan terhadapnya akan menerima error unknown-tool dari SDK, sebelum guard mana pun berjalan.
- Ketika tidak ada tool yang tersisa, server berhenti mengiklankan tools, dan `tools/list` menjawab "Method not found" alih-alih daftar kosong. Resources dan prompts bekerja dengan cara yang sama.
- Fungsi ini berjalan sekali per request HTTP. Melalui stdio, fungsi ini berjalan sekali per koneksi, dan sekali lagi ketika klien membuka koneksi dengan probe `server/discover` lalu melakukan fallback ke handshake 2025: dua kali pada satu koneksi, dengan `era` yang berbeda.
- Jika fungsi ini melempar error, atau mengembalikan primitif yang tidak diberikan kepadanya, request tersebut gagal. Server tidak pernah melayani seluruh primitif sebagai gantinya.

> info **Petunjuk** Klien menyimpan daftar yang diambilnya, sehingga perubahan pada apa yang dikembalikan `filter` (misalnya flag yang diaktifkan) baru terlihat setelah klien meminta daftar tools lagi.

#### Mendaftarkan primitif saat runtime

Decorator mendeklarasikan primitif yang Anda ketahui saat menulis kode. Beberapa di antaranya hanya ada saat runtime: admin toko mengaktifkan dan menonaktifkan kurir pengiriman, dan setiap kurir yang aktif mendapatkan tool pelacakan. Lakukan inject `McpRegistry` dan tambahkan dengan `register()`:

```typescript
@@filename(shipping/carrier.tools)
import { Injectable } from '@nestjs/common';
import { McpRegistry } from '@nestjs/mcp';
import * as z from 'zod';
import { CarriersService, type Carrier } from './carriers.service.js';

@Injectable()
export class CarrierTools {
  constructor(
    private readonly registry: McpRegistry,
    private readonly carriers: CarriersService,
  ) {}

  enable(carrier: Carrier) {
    this.registry.register(
      {
        kind: 'tool',
        name: `track-${carrier.id}`,
        host: CarrierTools,
        handler: ({ trackingNumber }: { trackingNumber: string }) =>
          this.carriers.track(carrier.id, trackingNumber),
        options: {
          description: `Track a ${carrier.name} parcel by its tracking number`,
          inputSchema: z.object({ trackingNumber: z.string() }),
          annotations: { readOnlyHint: true },
        },
      },
      { replace: true },
    );
  }

  disable(carrier: Carrier) {
    this.registry.unregister('tool', `track-${carrier.id}`);
  }
}
```

- Pendaftaran diperiksa sebagaimana method yang diberi decorator, dan `handler`-nya berjalan sebagai `(input, ctx)` melalui guard, interceptor, pipe, dan exception filter dari class `host` serta yang bersifat global. `host` harus berupa singleton provider dari aplikasi. `kind` juga dapat berupa `'resource'`, `'resource-template'`, atau `'prompt'`, dengan opsi dari decorator yang sesuai.
- `McpModule` mengekspor `McpRegistry`: lakukan inject di module yang mengimpor `McpModule.forRoot()`, atau teruskan `isGlobal: true`.
- Nama yang sudah digunakan merupakan error (untuk resource, URI yang sudah dilayani). Dengan `{{ '{' }} replace: true {{ '}' }}`, definisi baru menggantikan yang ditambahkan dengan `register()`, atau ditambahkan jika belum ada. `unregister()` menghapusnya, dan mengembalikan `false` jika tidak ada yang dapat dihapus. Resource boleh memiliki nama yang sama, sehingga keduanya berlaku pada setiap resource yang ditambahkan dengan `register()` di bawah nama tersebut.
- Mengganti atau membatalkan pendaftaran method yang diberi decorator akan melempar error. Sebagai gantinya, kecualikan dengan [`filter`](/mcp/primitives#visibilitas-per-request).
- Perubahan menjangkau server yang dibangun sejak saat itu, sehingga setiap request HTTP menerimanya. Proses stdio melayani satu koneksi, yang dibangun saat klien terhubung: daftarkan apa yang harus dilayani sebelum itu.
- Jika dipanggil sebelum `McpModule` diinisialisasi, misalnya dari constructor, `register()` menunggu hingga saat itu, dan `unregister()` membatalkannya.

> info **Petunjuk** `replace` dan `unregister()` memerlukan `@nestjs/mcp` 1.1.0 atau yang lebih baru; `register()` tersedia di 1.0.0. Module ini tidak mengirim notifikasi `list_changed`, sehingga klien melihat perubahan saat berikutnya meminta daftar tools.

#### Decorator

| Decorator | Opsi | Method dipanggil dengan |
| --- | --- | --- |
| `@Tool()` | `name`, `title`, `description`, `inputSchema`, `outputSchema`, `annotations`, `icons`, `_meta`, `scopes` | Argumen yang telah divalidasi, context |
| `@Resource()` | `uri`, `name`, `title`, `description`, `mimeType`, `size`, `annotations`, `icons`, `_meta`, `cacheHint`, `scopes` | `{{ '{' }}{{ '}' }}`, context (`ctx.uri`) |
| `@ResourceTemplate()` | `uriTemplate`, dan opsi yang sama | Variabel template, context |
| `@Prompt()` | `name`, `title`, `description`, `argsSchema`, `icons`, `_meta`, `scopes` | Argumen yang telah divalidasi, context |
