### Model Context Protocol (MCP)

`@nestjs/mcp` menjadikan aplikasi Nest sebagai server Model Context Protocol (MCP), yang tool, resource, dan prompt-nya berupa method dari provider Anda.

Toko daring makanan dan perlengkapan kucing menjawab banyak email: "di mana pesanan saya?", "apakah saya bisa mengubah alamat pengiriman?", "apakah kibble salmon sudah tersedia lagi?". Tim dukungan bekerja di dalam asisten AI (Claude, ChatGPT, atau agen di help desk mereka), dan asisten tersebut hanya dapat menjawab ketika dapat melihat apa yang dilihat oleh API pesanan.

[Model Context Protocol](https://modelcontextprotocol.io) (MCP) adalah cara asisten menjangkau sebuah aplikasi. Aplikasi menjalankan **server MCP**, dan mengekspos tiga jenis hal kepada asisten, yaitu **client MCP**:

- **Tools**, aksi yang dipanggil oleh model dengan argumen: mencari pesanan, mengubah alamatnya.
- **Resources**, data yang dibaca oleh client berdasarkan URI: katalog, satu pesanan.
- **Prompts**, template yang dipilih pengguna: "buat draf balasan tentang pesanan ini".

`@nestjs/mcp` mengubah method dari provider Anda menjadi tool, resource, dan prompt masing-masing dengan sebuah decorator. Semuanya berjalan melalui guard, interceptor, pipe, dan exception filter yang digunakan oleh route Anda, dan server dilayani dari aplikasi Nest yang sudah Anda miliki: melalui Streamable HTTP untuk asisten jarak jauh, dan melalui stdio untuk asisten yang menjalankannya sebagai proses lokal.

Dalam tutorial ini, Anda akan memberi API pesanan toko sebuah server MCP:

- [Tools](/mcp/primitives) untuk menemukan pesanan dan mengubah alamat pengirimannya, dengan schema yang dilihat oleh model dan divalidasi oleh server.
- Katalog sebagai [resource](/mcp/primitives#resources), dan setiap pesanan sebagai resource template.
- Sebuah [prompt](/mcp/primitives#prompts) untuk membuat draf balasan.
- Sebuah [guard](/mcp/primitives#guard-interceptor-pipe-dan-filter) yang hanya mengizinkan tim dukungan mengubah pesanan, dan sebuah interceptor yang mencatat setiap panggilan.
- [OAuth 2.1](/mcp/primitives#otorisasi) pada endpoint HTTP, dengan penyedia identitas toko, dan scope untuk mengubah pesanan.
- Server yang sama melalui [stdio](/mcp/transports#melalui-stdio), dan [pengujian](/mcp/testing) yang memanggilnya di memori.

> info **Petunjuk** Untuk membangun server MCP lengkap langkah demi langkah, mulai dari proyek kosong hingga kode teruji dengan token akses OAuth, data per tim, dan entry point stdio, ikuti [Bangun server MCP di Node.js](/tutorials/mcp-server).

#### Instalasi

Instal package tersebut, MCP TypeScript SDK yang menjadi dasarnya, dan Zod untuk schema:

```bash
$ npm i --save @nestjs/mcp @modelcontextprotocol/server zod
```

> info **Petunjuk** Schema dapat berasal dari library [Standard Schema](https://standardschema.dev) mana pun yang menghasilkan JSON Schema: Zod 4.2 atau yang lebih baru serta ArkType apa adanya, Valibot melalui `toStandardJsonSchema()` dari `@valibot/to-json-schema`, dan dokumen JSON Schema yang sudah Anda miliki melalui `fromJsonSchema()` dari `@modelcontextprotocol/server`. Schema Zod 3 ditolak saat startup: SDK tidak dapat mengubahnya menjadi JSON Schema.

#### Daftarkan module

Impor `McpModule` di root module. `name` dan `version` mengidentifikasi server bagi client; `instructions` memberi tahu model cara menggunakannya:

```typescript
@@filename(app.module)
import { Module } from '@nestjs/common';
import { McpModule } from '@nestjs/mcp';
import { OrdersModule } from './orders/orders.module.js';

@Module({
  imports: [
    McpModule.forRoot({
      name: 'cat-store',
      version: '1.0.0',
      instructions: 'Look orders up with find-order before changing them.',
    }),
    OrdersModule,
  ],
})
export class AppModule {}
```

Module ini mencari tool, resource, dan prompt pada setiap provider di aplikasi saat startup. `include: [OrdersModule]` membatasi pencarian pada module yang Anda cantumkan.

Jalankan aplikasi seperti biasa:

```typescript
@@filename(main)
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  await app.listen(3000);
}
bootstrap();
```

Endpoint MCP dilayani di `http://localhost:3000/mcp`, berdampingan dengan route milik aplikasi sendiri. Module yang sama juga dapat dilayani melalui stdio, kepada asisten yang menjalankan aplikasi sebagai proses lokal: lihat [Transports](/mcp/transports).

#### Cara panggilan dilayani

Saat aplikasi dimulai, module mencari method di provider-nya yang diberi decorator `@Tool()`, `@Resource()`, `@ResourceTemplate()`, dan `@Prompt()`. Module mengubah setiap schema menjadi JSON Schema satu kali, dan gagal saat startup untuk hal-hal yang jika tidak akan baru bermasalah nanti: dua tool dengan satu nama, nama tool di luar aturan penamaan MCP, provider berlingkup request, `scopes` tanpa `auth`.

Setiap request HTTP ke endpoint kemudian dilayani secara terpisah. Module membangun server MCP untuk request tersebut dari apa yang ditemukannya saat startup (semuanya, atau yang dipilih oleh `filter` untuk request tersebut), [MCP TypeScript SDK](https://github.com/modelcontextprotocol/typescript-sdk) menangani protokolnya, dan sebuah panggilan melalui langkah-langkah berikut:

1. Dengan `auth`, token akses diverifikasi, dan scope panggilan diperiksa.
2. SDK memvalidasi argumen terhadap schema. Argumen yang ditolak tidak pernah sampai ke method Anda: model diberi tahu apa yang salah, dan dapat mencoba lagi.
3. Guard Anda berjalan, lalu interceptor dan pipe Anda, seperti di sekitar route handler.
4. Method berjalan, dengan argumen dan context panggilan.
5. Apa yang dikembalikan menjadi hasil MCP. Apa yang dilemparkan melalui exception filter Anda, dan menjadi error yang dipahami oleh client.

Tidak ada yang disimpan di antara request, sehingga server dapat berjalan di sebanyak mungkin instance yang Anda inginkan, di belakang load balancer mana pun. Melalui stdio, satu server melayani koneksi selama proses berjalan.

#### Konfigurasi async

`forRootAsync()` mengambil opsi dari sebuah factory, provider `useClass`, atau `useExisting`. `path`, `endpointVersion`, `decorators`, dan `imports` tetap berada di level teratas, karena route module sudah diketahui saat didefinisikan; verifier dari factory adalah sebuah instance:

```typescript
McpModule.forRootAsync({
  imports: [ConfigModule, AuthModule],
  inject: [ConfigService, IdentityProviderTokenVerifier],
  useFactory: (config: ConfigService, verifier: IdentityProviderTokenVerifier) => ({
    name: 'cat-store',
    version: config.get('VERSION'),
    auth: {
      verifier,
      resource: config.get('MCP_RESOURCE'),
      authorizationServers: [config.get('IDENTITY_PROVIDER_URL')],
    },
  }),
}),
```

#### Opsi module

| Opsi | Default | Deskripsi |
| --- | --- | --- |
| `name`, `version` | | Wajib. Identitas server, dikirim ke client |
| `title`, `description`, `websiteUrl`, `icons` | | Informasi tambahan identitas server, untuk ditampilkan kepada client |
| `instructions` | | Cara model seharusnya menggunakan server: berupa string, atau (1.1.0 atau yang lebih baru) fungsi dari tujuan pembuatan setiap server, seperti yang diterima `filter`, misalnya untuk menjelaskan hanya data yang dapat dijangkau oleh token |
| `include` | setiap module | Module yang provider-nya dicari untuk tool, resource, dan prompt |
| `filter` | setiap primitif | Memilih primitif yang dilayani untuk setiap request atau koneksi. Lihat [Visibilitas per request](/mcp/primitives#visibilitas-per-request) |
| `extensions` | | Ekstensi MCP, seperti `io.modelcontextprotocol/tasks`, yang diteruskan ke server SDK (eksperimental di sana), atau fungsi yang memilihnya seperti `filter`. Setiap `setup` berjalan per request HTTP (per koneksi melalui stdio), jadi simpan state seperti task store di dalam provider. Apa yang mereka daftarkan berjalan di luar guard, interceptor, pipe, dan filter, dan `filter` tidak melihatnya. Memerlukan 1.1.0 atau yang lebih baru dan `@modelcontextprotocol/server` 2.5.0 atau yang lebih baru |
| `path` | `'mcp'` | Route endpoint HTTP. `false` jika tidak ada. Level teratas `forRootAsync()` |
| `endpointVersion` | | Versi endpoint, jika versioning diaktifkan. Level teratas `forRootAsync()` |
| `decorators` | `[]` | Class decorator yang diterapkan pada controller endpoint. Level teratas `forRootAsync()` |
| `imports` | `[]` | Module yang ekspornya diinjeksi oleh class `verifier`. Level teratas `forRootAsync()` |
| `http.legacy` | `'stateless'` | `'reject'` hanya melayani revisi 2026-07-28 |
| `http.responseMode` | `'auto'` | `'json'` atau `'sse'` menetapkan bentuk response untuk request 2026-07-28 |
| `http.allowedOrigins` | `localhost`, `127.0.0.1`, `[::1]` | Nama host yang boleh disebutkan oleh header `Origin` request; request tanpa header tersebut tetap lolos. Berupa daftar akan menggantikan default, `false` mematikan pemeriksaan |
| `http.allowedHosts` | tidak diperiksa | Nama host yang harus disebutkan oleh header `Host` |
| `http.maxRequestBodySize` | 4 MiB | Untuk body yang tidak di-parse oleh platform |
| `auth.verifier` | | Class atau instance dengan `verifyAccessToken(token)` |
| `auth.resource` | | URL kanonis server, dan audience dari token-nya |
| `auth.authorizationServers` | | Issuer yang token-nya diterima |
| `auth.scopesSupported`, `auth.requiredScopes` | | Scope yang diiklankan, dan scope yang dibutuhkan setiap request |
| `auth.resourceName`, `auth.resourceDocumentation` | | Metadata protected resource tambahan |
| `stdio.legacy` | `'serve'` | `'reject'` menolak koneksi yang dibuka dengan handshake 2025 |

#### Contoh

Contoh yang dapat dijalankan tersedia [di sini](https://github.com/nestjs/mcp/tree/master/sample).
