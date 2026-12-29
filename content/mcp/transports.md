### Transport

Server dilayani melalui dua transport: Streamable HTTP, dari aplikasi Nest yang sudah Anda miliki, untuk asisten yang terhubung melalui jaringan; dan stdio, dari konteks aplikasi standalone, untuk asisten yang meluncurkan server sebagai proses lokal. Keduanya melayani tools, resources, dan prompts yang sama.

#### Endpoint HTTP

Endpoint adalah sebuah controller yang ditambahkan module pada `path` (default `'mcp'`): global prefix, versioning, middleware, CORS, dan HTTP guard berlaku padanya seperti route mana pun, sehingga dengan `app.setGlobalPrefix('api')` endpoint berada di `/api/mcp`, dan `app.setGlobalPrefix('api', {{ '{' }} exclude: ['mcp'] {{ '}' }})` menjaganya tetap di `/mcp`. `endpointVersion` mengatur versinya saat versioning aktif (`VERSION_NEUTRAL` menjaganya tetap di `/mcp` meskipun ada `defaultVersion`), dan `decorators` menerapkan class decorator padanya, seperti `[Public()]` untuk mengecualikannya dari guard autentikasi global, atau `[UseGuards(ApiKeyGuard)]`.

Server yang hanya dipanggil oleh agen Anda sendiri, bukan oleh pengguna melalui asisten, dapat berjalan tanpa OAuth. Sebagai gantinya, sebuah guard pada route endpoint memeriksa API key, yang dapat Anda kirimkan sebagai header request oleh klien yang terhubung ke server jarak jauh:

```typescript
@@filename(api-key.guard)
import {
  Injectable,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import type { Request } from 'express';
import { createHash, timingSafeEqual } from 'node:crypto';

@Injectable()
export class ApiKeyGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<Request>();
    const key = process.env.MCP_API_KEY;
    const given = request.headers['x-api-key'];
    return !!key && typeof given === 'string' && sameSecret(given, key);
  }
}

/** Compares in constant time, so response times don't give the key away. */
function sameSecret(given: string, expected: string): boolean {
  const digest = (value: string) => createHash('sha256').update(value).digest();
  return timingSafeEqual(digest(given), digest(expected));
}
```

```typescript
@@filename(app.module)
McpModule.forRoot({
  name: 'cat-store',
  version: '1.0.0',
  decorators: [UseGuards(ApiKeyGuard)],
}),
```

Request tanpa key tersebut akan menerima 403 sebelum pesan MCP mana pun dibaca.

Endpoint ini melayani setiap request secara stateless: setiap request mendapatkan instance server sendiri, dan tidak ada yang disimpan antar-request. Beberapa instance aplikasi di belakang load balancer tidak memerlukan session affinity dan tidak berbagi apa pun. Klien dengan revisi protokol 2026-07-28 dan revisi 2025 dilayani pada endpoint yang sama; `http: {{ '{' }} legacy: 'reject' {{ '}' }}` menjadikannya khusus untuk 2026-07-28 saja.

Request 2026-07-28 dijawab dengan body JSON, atau dengan stream server-sent events ketika method mengirimkan sesuatu sebelum hasilnya, seperti notifikasi progres. `http: {{ '{' }} responseMode: 'json' {{ '}' }}` tidak pernah melakukan streaming, dan membuang notifikasi progres; `'sse'` selalu melakukan streaming.

Beberapa pengaturan penting di lingkungan produksi:

- **Halaman dari situs lain.** Endpoint memeriksa header `Origin`: request dari halaman web di situs lain, yang dibuat oleh browser pengguna, akan menerima 403. Request tanpa header `Origin` akan lolos, sehingga asisten, CLI, dan hosted connector, yang bukan browser dan tidak mengirimkannya, tidak terpengaruh. Secara default, hanya halaman pada `localhost`, `127.0.0.1`, dan `[::1]` yang diizinkan masuk. Untuk melayani klien berbasis browser, cantumkan hostname-nya, `http: {{ '{' }} allowedOrigins: ['support.catstore.example'] {{ '}' }}` (daftar ini menggantikan nilai default), atau matikan pemeriksaan dengan `allowedOrigins: false`.
- **DNS rebinding.** Server yang terikat pada `localhost` juga dapat dijangkau oleh halaman yang domainnya sendiri mengarah ke `127.0.0.1`: request-nya mencantumkan domain tersebut sebagai `Host`. Sebutkan host yang dilayani server, `http: {{ '{' }} allowedHosts: ['localhost', '127.0.0.1', '[::1]'] {{ '}' }}`, dan request dengan header `Host` lain akan menerima 403. Header `Host` tidak diperiksa kecuali Anda mengatur `allowedHosts`.
- **Ukuran body.** Argumen tool tiba di dalam body request, yang dibaca lebih dulu oleh body parser platform Anda: batas default adalah 100 KB pada Express dan Node adapter. Tingkatkan batasnya dengan `app.useBodyParser('json', {{ '{' }} limit: '4mb' {{ '}' }})`.
- **CORS.** Klien berbasis browser pada origin lain perlu dicantumkan di kedua tempat: di `allowedOrigins`, berdasarkan hostname, dan di konfigurasi CORS Anda, yang juga mengizinkan header request `Authorization`, `Content-Type`, `Mcp-Protocol-Version`, `Mcp-Method`, dan `Mcp-Name` serta mengekspos `WWW-Authenticate`: `app.enableCors({{ '{' }} origin: ['https://support.catstore.example'], exposedHeaders: ['WWW-Authenticate'] {{ '}' }})`.

Untuk dasbor dukungan di `https://support.catstore.example` yang memanggil server dari browser, dengan argumen tool yang lebih besar daripada yang diizinkan Express secara default:

```typescript
@@filename(app.module)
McpModule.forRoot({
  name: 'cat-store',
  version: '1.0.0',
  http: { allowedOrigins: ['support.catstore.example'] },
}),
```

```typescript
@@filename(main)
const app = await NestFactory.create<NestExpressApplication>(AppModule);
app.useBodyParser('json', { limit: '4mb' });
app.enableCors({
  origin: ['https://support.catstore.example'],
  allowedHeaders: [
    'Authorization',
    'Content-Type',
    'Mcp-Protocol-Version',
    'Mcp-Method',
    'Mcp-Name',
  ],
  exposedHeaders: ['WWW-Authenticate'],
});
await app.listen(3000);
```

#### Melalui stdio

Asisten di mesin pengguna (Claude Desktop, Claude Code, atau IDE) dapat meluncurkan server sebagai proses lokal, lalu berkomunikasi dengannya melalui stdin dan stdout. Sajikan module yang sama dari konteks aplikasi mandiri (standalone):

```typescript
@@filename(stdio)
import { NestFactory } from '@nestjs/core';
import { McpStdioLogger, McpStdioServer } from '@nestjs/mcp';
import { AppModule } from './app.module.js';

async function bootstrap() {
  const app = await NestFactory.createApplicationContext(AppModule, {
    logger: new McpStdioLogger(),
  });
  await app.get(McpStdioServer).listen();
  await app.close();
}
bootstrap();
```

stdout membawa protokol, dan logger bawaan Nest menulis ke sana: `McpStdioLogger` menulis setiap level ke stderr, yang ditampilkan oleh klien sebagai log server. `listen()` selesai (resolve) saat klien menutup stdin, lalu `app.close()` memungkinkan proses berhenti. Melalui stdio, spesifikasi mengambil kredensial dari environment, bukan dari OAuth, sehingga `scopes` tidak diperiksa di sana; guard tetap berjalan. Atur `path: false` pada aplikasi yang hanya melayani stdio.

Klien memulai proses dari sebuah perintah. Asisten desktop dan IDE menerimanya dalam konfigurasi seperti berikut, di sini dengan variabel environment untuk server:

```json
{
  "mcpServers": {
    "cat-store": {
      "command": "node",
      "args": ["/path/to/cat-store/dist/stdio.js"],
      "env": { "CAT_STORE_API_KEY": "..." }
    }
  }
}
```

Proses tersebut milik satu pengguna, di mesinnya sendiri, selama klien menjalankannya. Tidak ada OAuth di sana: apa pun yang dibutuhkan server, seperti API key, berasal dari environment yang diteruskan klien, dan provider Anda membacanya dari `process.env`. Klien dari kedua era protokol dilayani; `stdio: {{ '{' }} legacy: 'reject' {{ '}' }}` menolak koneksi yang dibuka dengan handshake 2025.

Satu build dapat melayani kedua transport: `main.ts` menjalankan aplikasi HTTP, dan klien yang meluncurkan server menjalankan `stdio.ts`.

#### NestJS Observe

Dengan [NestJS Observe](https://observe.nestjs.com) (`@nestjs/observe`) di dalam aplikasi, setiap pemanggilan MCP mencantumkan nama operasinya, `tools/call find-order` atau `resources/read orders://{{ '{' }}orderId{{ '}' }}`, alih-alih semuanya menjadi `POST /mcp`. Tidak ada yang perlu dikonfigurasi.

#### Daftar periksa produksi

- `auth` dikonfigurasi pada server yang dapat dijangkau dari jaringan, dengan `resource` berupa URL publiknya.
- `allowedHosts` pada server yang terikat ke `localhost`.
- Klien berbasis browser yang memanggil server, jika ada, berada di `allowedOrigins` dan di origin CORS Anda: secara default, hanya halaman di localhost yang diizinkan masuk.
- Batas body parser lebih besar daripada argumen tool terbesar Anda.
- Deskripsi tool dan teks `.describe()` ditulis untuk model: hanya itu yang diketahuinya tentang tool Anda.
- `annotations.readOnlyHint` pada tool yang tidak mengubah apa pun, sehingga klien tidak meminta konfirmasi pengguna sebelum setiap pemanggilan.
- `McpStdioLogger` pada entry point stdio: apa pun selain itu yang ditulis ke stdout akan merusak protokol.
