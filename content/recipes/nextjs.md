### Next.js

Aplikasi Next.js dapat menggunakan Nest sebagai backend-nya: satu repository, satu origin untuk browser, dan schema request yang dibagikan oleh kedua aplikasi.

Route handler dan Server Actions sudah cukup untuk backend berskala kecil. Seiring pertumbuhannya, dengan background job, webhook, API publik, klien mobile, atau timnya sendiri, ia membutuhkan struktur yang diberikan oleh Nest: module, dependency injection, guard, dan validasi di setiap route. Next.js tetap menangani rendering, dan Nest mengambil alih segala sesuatu di belakangnya:

| Next.js | Nest |
| --- | --- |
| Halaman, layout, dan Server Components | API, dan aturan bisnis di belakangnya |
| Formulir, dan state pada browser | Memvalidasi apa yang dikirim oleh formulir |
| Mengambil data untuk dirender | Basis data, dan setiap sumber data lainnya |
| | Sign-in, izin, webhook, queue, pekerjaan terjadwal |
| | Klien lain, seperti aplikasi mobile |

Halaman ini menyiapkan aplikasi Nest di samping aplikasi Next.js, lalu memindahkan backend dari satu ke yang lainnya:

- Keduanya berada dalam satu repository, sebagai npm workspaces.
- Browser memanggil `/api` pada origin Next.js, dan Next.js meneruskan request ke Nest, sehingga cookie berfungsi tanpa CORS.
- Schema Zod dalam package bersama memvalidasi formulir di browser dan request yang sama di Nest.
- Route handler yang sudah Anda miliki tetap merespons, dan [dipindahkan ke Nest](/recipes/nextjs#migrasi-backend-nextjs-ke-nest) satu per satu.

#### Tata letak proyek

```bash
acme/
├── apps/
│   ├── api/          # Nest
│   └── web/          # Next.js
├── packages/
│   └── contracts/    # schemas and types both apps use
└── package.json
```

`package.json` di root mendeklarasikan workspaces:

```json
@@filename(package.json)
{
  "name": "acme",
  "private": true,
  "workspaces": ["apps/*", "packages/*"]
}
```

Buat kedua aplikasi tanpa menginstal package-nya, lalu instal semuanya sekaligus dari root:

```bash
$ npx @nestjs/cli new api --directory apps/api --skip-git --skip-install --package-manager npm
$ npx create-next-app@latest apps/web --yes --src-dir --disable-git --skip-install
$ npm install
```

`--skip-git` juga meninggalkan aplikasi Nest tanpa `.gitignore`, jadi tambahkan satu di root repository:

```bash
node_modules
dist
.env
```

Server pengembangan Next.js menggunakan port `3000`, jadi berikan Nest port lain di `apps/api/src/main.ts`, dan letakkan route-nya di bawah `/api`, yaitu path yang akan dipanggil oleh browser:

```typescript
@@filename(apps/api/src/main)
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  app.setGlobalPrefix('api');
  await app.listen(process.env.PORT ?? 3001);
}

await bootstrap();
```

#### Kirim `/api` ke Nest

[Rewrites](https://nextjs.org/docs/app/api-reference/config/next-config-js/rewrites) Next.js meneruskan request ke server lain dan mengembalikan response-nya, tanpa browser melihat adanya redirect. Di `apps/web/next.config.ts`, kirim setiap request `/api` yang tidak dijawab sendiri oleh aplikasi Next.js ke Nest:

```typescript
@@filename(apps/web/next.config)
import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  async rewrites() {
    return {
      fallback: [
        {
          source: '/api/:path*',
          destination: `${process.env.API_URL}/api/:path*`,
        },
      ],
    };
  },
};

export default nextConfig;
```

Browser berkomunikasi dengan satu origin, yaitu milik Next.js. Cookie yang ditetapkan oleh Nest, seperti sesi, disimpan untuk origin tersebut dan dikirim kembali pada setiap request ke sana, sehingga mencapai Nest maupun Next.js, dan Nest tidak memerlukan konfigurasi [CORS](/security/cors).

Rewrite `fallback` berjalan setelah Next.js memeriksa semua halaman dan route handler-nya, termasuk yang dinamis. Jadi route handler yang sudah ada, seperti `src/app/api/orders/[id]/route.ts`, tetap menjawab request-nya, dan hanya sisanya yang sampai ke Nest. Path `/api` yang tidak dimiliki oleh kedua aplikasi akan mendapatkan response `404` dari Nest. Rewrite `afterFiles` akan berjalan sebelum route dinamis, dan meneruskan request route handler tersebut ke Nest.

Tetapkan `API_URL` untuk pengembangan di `apps/web/.env.development`:

```bash
API_URL=http://localhost:3001
```

> warning **Peringatan** Next.js membaca `rewrites()` saat mem-build aplikasi, jadi `API_URL` juga harus ditetapkan untuk `next build`: nilai yang berbeda saat aplikasi dijalankan tidak mengubah tujuan rewrite-nya.

Segala hal yang dilakukan API melewati rewrite tanpa tersentuh: cookie, body request mentah untuk signature [webhook](/http/webhooks), [server-sent events](/http/server-sent-events) saat ditulis, dan [WebSockets](/websockets/gateways) dengan adapter `ws`. Dua batasan gagal secara buruk, dengan `500` dan tanpa pesan error yang berguna: body request di atas 10 MB, dan response yang membutuhkan waktu lebih dari 30 detik untuk mulai, seperti panggilan ke language model. Naikkan keduanya dengan dua opsi eksperimental Next.js:

```typescript
@@filename(apps/web/next.config)
const nextConfig: NextConfig = {
  experimental: {
    proxyClientMaxBodySize: '100mb',
    proxyTimeout: 120_000,
  },
  // ...
};
```

Nest juga melihat server Next.js sebagai klien, jadi `req.ip` adalah alamatnya, dan apa pun yang membatasi request per alamat IP, seperti [`@nestjs/throttler`](/security/rate-limiting), memperlakukan semua pengunjung Anda sebagai satu. Next.js tidak menambahkan `X-Forwarded-For` sendiri, tetapi ia meneruskan yang ditetapkan oleh load balancer di depannya. Jika Anda memilikinya, percayai server Next.js: panggil `app.set('trust proxy', 1)` pada `NestExpressApplication`, atau teruskan alamatnya (`'loopback'` saat berjalan di host yang sama) sebagai opsi `trustProxy` dari `FastifyAdapter` atau `NodeAdapter` (lihat [Rate limiting](/security/rate-limiting#proxy)). Tanpa itu, biarkan nonaktif, atau pengunjung dapat mengklaim alamat apa pun.

#### Bagikan schema antar aplikasi

Nest memvalidasi body request terhadap schema [Standard Schema](https://standardschema.dev/) apa pun, seperti schema Zod (lihat [Validasi berbasis schema](/application/validation#validasi-berbasis-schema)). Letakkan schema dalam package tersendiri, `packages/contracts`, sehingga aplikasi Next.js memvalidasi formulirnya dengan schema yang sama persis dengan yang digunakan Nest untuk memeriksa request, dan keduanya menggunakan tipe yang disimpulkan (inferred) darinya.

```json
@@filename(packages/contracts/package.json)
{
  "name": "@acme/contracts",
  "private": true,
  "type": "module",
  "exports": {
    ".": {
      "types": "./dist/index.d.ts",
      "default": "./dist/index.js"
    }
  },
  "scripts": {
    "build": "tsc",
    "dev": "tsc --watch"
  },
  "dependencies": {
    "zod": "^4.0.0"
  },
  "devDependencies": {
    "typescript": "^6.0.0"
  }
}
```

```json
@@filename(packages/contracts/tsconfig.json)
{
  "compilerOptions": {
    "module": "nodenext",
    "target": "es2023",
    "declaration": true,
    "outDir": "dist",
    "rootDir": "src",
    "strict": true
  },
  "include": ["src"]
}
```

```typescript
@@filename(packages/contracts/src/index)
import { z } from 'zod';

export const createOrderSchema = z.object({
  productId: z.string().min(1),
  quantity: z.number().int().min(1).max(20),
});
export type CreateOrderInput = z.infer<typeof createOrderSchema>;

export const orderSchema = createOrderSchema.extend({
  id: z.string(),
  status: z.enum(['pending', 'paid', 'shipped']),
});
export type Order = z.infer<typeof orderSchema>;
```

Package tersebut dikompilasi, sehingga kedua aplikasi mengimpor JavaScript biasa beserta deklarasi tipenya. Tambahkan ke kedua aplikasi, dan build-lah (`npm run dev -w @acme/contracts` mem-build ulang setiap kali ada perubahan):

```bash
$ npm install
$ npm i --save @acme/contracts -w api -w web
$ npm run build -w @acme/contracts
```

Di Nest, ikat `StandardSchemaValidationPipe` dan teruskan schema ke `@Body()`:

```typescript
@@filename(apps/api/src/main)
import { StandardSchemaValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  app.setGlobalPrefix('api');
  app.useGlobalPipes(new StandardSchemaValidationPipe());
  await app.listen(process.env.PORT ?? 3001);
}

await bootstrap();
```

```typescript
@@filename(apps/api/src/orders/orders.controller)
import { Body, Controller, Get, Post } from '@nestjs/common';
import { createOrderSchema, type CreateOrderInput, type Order } from '@acme/contracts';
import { OrdersService } from './orders.service.js';

@Controller('orders')
export class OrdersController {
  constructor(private readonly ordersService: OrdersService) {}

  @Get()
  findAll(): Promise<Order[]> {
    return this.ordersService.findAll();
  }

  @Post()
  create(@Body({ schema: createOrderSchema }) input: CreateOrderInput): Promise<Order> {
    return this.ordersService.create(input);
  }
}
```

Di Next.js, sebuah formulir memeriksa input-nya dengan schema yang sama sebelum mengirim apa pun:

```typescript
const input = createOrderSchema.safeParse({
  productId: formData.get('productId'),
  quantity: Number(formData.get('quantity')),
});
if (!input.success) {
  setError(input.error.issues[0].message);
  return;
}
await fetch('/api/orders', {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(input.data),
});
```

Request yang tidak berasal dari formulir Anda, baik dari skrip maupun versi aplikasi yang lebih lama, tetap diperiksa oleh Nest:

```json
{
  "statusCode": 400,
  "error": "Bad Request",
  "message": [
    "productId: Too small: expected string to have >=1 characters",
    "quantity: Too big: expected number to be <=20"
  ]
}
```

Untuk menjalankan semuanya dengan satu perintah, tambahkan `concurrently` ke root, dan dua skrip ke `package.json`-nya. Package bersama harus di-build sebelum aplikasi yang mengimpornya:

```bash
$ npm i --save-dev concurrently
```

```json
@@filename(package.json)
{
  "scripts": {
    "dev": "npm run build -w @acme/contracts && concurrently -n contracts,api,web \"npm run dev -w @acme/contracts\" \"npm run start:dev -w api\" \"npm run dev -w web\"",
    "build": "npm run build -w @acme/contracts && npm run build -w api && npm run build -w web"
  }
}
```

#### Masuknya pengguna (sign in)

Sign-in menjadi tanggung jawab Nest, karena API adalah yang dilindunginya. [`@nestjs/authentication`](/security/authentication) menyimpan sesi dalam cookie `HttpOnly`, dan sebuah formulir melakukan sign in dengan mengirim POST ke `/api/auth/sign-in` melalui rewrite, seperti request lain dari browser. Bab tersebut membangunnya, dan ada satu pengaturan yang spesifik untuk berjalan di belakang Next.js.

Module tersebut mengabaikan cookie sesi pada `POST` dari origin lain, dan menolak sign-in darinya, untuk menghentikan cross-site request forgery. Di belakang rewrite, host Nest sendiri adalah `localhost:3001` sedangkan `Origin` browser adalah `http://localhost:3000`. Browser yang mengirim `Sec-Fetch-Site` tetap lolos, tetapi klien yang hanya mengirim `Origin` akan mendapatkan `403`. Jadi cantumkan origin Next.js sebagai tepercaya:

```typescript
@@filename(apps/api/src/app.module)
AuthenticationModule.forRoot({
  session: {
    absoluteTtl: '14d',
    idleTtl: '3d',
    trustedOrigins: [process.env.WEB_ORIGIN ?? 'http://localhost:3000'],
  },
}),
```

Request dari origin lain tetap ditolak.

#### Panggil Nest dari server Next.js

Server Components dan Server Actions berjalan di server Next.js, sehingga keduanya memanggil Nest secara langsung, tanpa rewrite. Cookie browser tidak ikut terbawa pada request tersebut kecuali Anda meneruskannya, jadi letakkan itu dalam satu helper:

```typescript
@@filename(apps/web/src/lib/api)
import { cookies } from 'next/headers';

/** Calls Nest from the Next.js server, on behalf of the browser that made the request. */
export async function api(path: string, init: RequestInit = {}) {
  const headers = new Headers(init.headers);
  headers.set('cookie', (await cookies()).toString());
  return fetch(`${process.env.API_URL}/api${path}`, { ...init, headers });
}
```

```typescript
@@filename(apps/web/src/app/orders/page.tsx)
import { redirect } from 'next/navigation';
import type { Order } from '@acme/contracts';
import { api } from '@/lib/api';

export default async function OrdersPage() {
  const response = await api('/orders');
  if (response.status === 401) {
    redirect('/sign-in');
  }
  const orders: Order[] = await response.json();
  return (
    <ul>
      {orders.map((order) => (
        <li key={order.id}>
          {order.productId} × {order.quantity} ({order.status})
        </li>
      ))}
    </ul>
  );
}
```

> warning **Peringatan** Halaman yang melakukan fetch tanpa membaca cookie dapat dirender saat `next build`, sehingga Nest harus dapat dijangkau dari build, atau build akan gagal dengan `fetch failed`.

#### Migrasi backend Next.js ke Nest

[Panduan backend](https://nextjs.org/docs/app/guides/backend-for-frontend) resmi Next.js mengatakan bahwa kemampuan backend-nya "bukanlah pengganti backend penuh". Backend Next.js bekerja dengan baik sampai ia harus menjadi backend sesungguhnya, dan melewati titik itu backend terpisah bisa menjadi pilihan yang lebih sederhana.

##### Mengapa bisa lebih sederhana

Bukan karena kodenya lebih sedikit. Keempat endpoint yang sama (daftar, buat, baca, dan batalkan pesanan, untuk pengguna yang sudah sign in) menghasilkan jumlah baris yang hampir sama di route handler maupun di controller dan service Nest. Yang berubah adalah hal-hal yang harus Anda ingat:

| | Route handlers | Nest |
| --- | --- | --- |
| Memeriksa sesi | Di setiap handler, empat kali di sini. Handler yang lupa akan menjadi publik | Sekali, di dalam [global guard](/security/authentication). Route baru menjawab `401` sampai Anda menandainya dengan `@Public()` |
| Memvalidasi body | Setiap handler mem-parse-nya dan membuat `400`-nya sendiri | `@Body({{ '{' }} schema {{ '}' }})`, dan handler hanya berjalan dengan input yang valid |
| Data yang tidak ditemukan | Setiap handler membuat `404`-nya sendiri, dan helper tidak bisa mengakhiri request untuknya | `throw new NotFoundException()` dari mana saja, seperti dari service |
| Menguji logika | Handler membaca `cookies()`, yang melempar `was called outside a request scope`, jadi pengujian harus melakukan mock `next/headers` | Service adalah sebuah class: `new OrdersService()`, tanpa HTTP dan tanpa mock framework |
| Menemukan endpoint | Satu berkas per path, dengan path di dalam nama folder | Satu controller per sumber daya |
| Pekerjaan terjadwal | Tidak ada bawaan, jadi platform harus memanggil URL | `@Cron()`, di proses yang sama dengan sisa aplikasi |
| WebSockets | Tidak akan berfungsi di tempat handler di-deploy sebagai lambda function, kata panduan yang sama | [Gateways](/websockets/gateways) |

Berikut adalah salah satu dari keempat endpoint tersebut di keduanya. Sebagai route handler:

```typescript
@@filename(apps/web/src/app/api/orders/[id]/cancel/route.ts)
import { NextResponse } from 'next/server';
import { db, getSession } from '@/lib/backend';

export async function POST(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ message: 'Unauthorized' }, { status: 401 });
  }
  const { id } = await params;
  const order = db.find(id);
  if (!order || order.userId !== session.userId) {
    return NextResponse.json({ message: 'Not found' }, { status: 404 });
  }
  order.status = 'cancelled';
  return NextResponse.json(order);
}
```

Handler lainnya mengulangi baris-baris pertamanya. Di Nest, guard sudah memeriksa sesi, dan service memegang aturannya, di mana method lain dapat menggunakannya kembali dan pengujian dapat menjangkaunya:

```typescript
@@filename(apps/api/src/orders/orders.controller)
@Post(':id/cancel')
@HttpCode(200)
cancel(@CurrentUser() user: User, @Param('id') id: string) {
  return this.ordersService.cancel(user.id, id);
}
```

```typescript
@@filename(apps/api/src/orders/orders.service)
findOne(userId: string, id: string) {
  const order = this.rows.get(id);
  if (!order || order.userId !== userId) {
    throw new NotFoundException();
  }
  return order;
}

cancel(userId: string, id: string) {
  const order = this.findOne(userId, id);
  order.status = 'cancelled';
  return order;
}
```

```typescript
@@filename(apps/api/src/orders/orders.service.spec)
it("doesn't let another user cancel an order", () => {
  const orders = new OrdersService();
  const { id } = orders.create('u1', { productId: 'kibble', quantity: 1 });
  expect(() => orders.cancel('u2', id)).toThrow(NotFoundException);
});
```

Anda bisa mencapai sebagian perjalanan dengan helper: wrapper `withSession()`, lalu satu untuk validasi, lalu satu yang mengubah error menjadi response. Itu adalah langkah yang masuk akal, dan pada dasarnya sama dengan menulis guard, pipe, dan exception filter Anda sendiri.

Hal ini memang ada biayanya. Ada aplikasi kedua yang harus di-deploy, rewrite yang harus dikonfigurasi, dan satu lompatan jaringan antara Server Component dan datanya. Jika backend Anda hanya beberapa handler dengan satu klien dan tanpa pekerjaan latar belakang, tetaplah gunakan route handler.

##### Apa yang diletakkan di mana

Tulis endpoint baru di Nest, dan pindahkan endpoint yang sudah ada saat Anda mengubahnya nanti. Setiap bagian backend Next.js memiliki tempatnya masing-masing:

| Di Next.js | Di Nest |
| --- | --- |
| Route handler | Method [controller](/controllers) |
| Query database di dalam Server Component atau Server Action | [Service](/providers) di balik sebuah endpoint, yang dipanggil melalui `api()` |
| `getSession()` di bagian atas setiap handler | Guard global dari [`@nestjs/authentication`](/security/authentication), dan `@CurrentUser()` |
| Memeriksa `request.json()` secara manual | `@Body({{ '{' }} schema {{ '}' }})` |
| Pemeriksaan role di dalam handler | [`@nestjs/authorization`](/security/authorization) |
| Route handler webhook yang membaca `request.text()` | `@VerifyWebhook()` dari [`@nestjs/webhooks`](/http/webhooks) |
| Route cron yang dipanggil oleh platform | `@Cron()` dari [`@nestjs/schedule`](/application/task-scheduling) |
| Pekerjaan yang dijalankan dengan `after()`, seperti mengirim email | Sebuah [queue](/application/queues), dan [`@nestjs/mail`](/application/mail) |

##### Pindahkan satu route

Tulis endpoint di Nest dengan path yang sama, lalu hapus route handler-nya. URL tidak berubah, sehingga tidak ada client yang perlu diubah. Karena route handler dijalankan sebelum rewrite, keduanya dapat berada di dalam kode hingga Anda menghapus route handler tersebut.

Kemudian periksa apa yang dapat dilihat oleh client:

- **Kode status.** `NextResponse.json()` mengembalikan `200` pada `POST`, sedangkan `POST` di Nest mengembalikan `201` kecuali Anda menambahkan `@HttpCode(200)`.
- **Bentuk error**, yang kini menjadi `{{ '{' }} statusCode, message, error {{ '}' }}`. Sebuah [global exception filter](/migrating/express#pertahankan-hal-yang-berubah-tanpa-error) mempertahankan bentuk lama jika client bergantung padanya.
- **Segmen dinamis.** `[id]` menjadi `:id`, dan catch-all `[...path]` menjadi `*path`, yang `@Param('path')`-nya berupa array segmen.

##### Pindahkan query keluar dari halaman

Server Component atau Server Action yang melakukan query ke database secara langsung kini diganti dengan melakukan request, dan query tersebut dipindahkan ke service Nest:

```typescript
@@filename(apps/web/src/app/orders/actions)
'use server';

import { revalidatePath } from 'next/cache';
import { createOrderSchema } from '@acme/contracts';
import { api } from '@/lib/api';

export async function placeOrder(formData: FormData) {
  const input = createOrderSchema.parse({
    productId: formData.get('productId'),
    quantity: Number(formData.get('quantity')),
  });
  const response = await api('/orders', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(input),
  });
  if (!response.ok) {
    throw new Error('The order was refused.');
  }
  revalidatePath('/orders');
}
```

Ketika tidak ada lagi bagian di `apps/web` yang mengimpor database client, hapus database client tersebut dari aplikasi Next.js agar tidak ada halaman yang dapat memintas API.

#### Deployment

Kedua aplikasi di-deploy secara terpisah. Apa pun platformnya, urutannya tetap sama: build `@acme/contracts`, lalu aplikasi-aplikasi tersebut, dengan `API_URL` yang sudah diatur untuk `next build`.

Nest dapat berjalan di mana pun Node.js berjalan (lihat [Deployment](/deployment)). Jika Anda men-deploy aplikasi Next.js di Vercel, atur `API_URL` pada environment-nya ke alamat Nest. Vercel juga dapat [men-deploy Nest](https://vercel.com/docs/frameworks/backend/nestjs) sebagai proyek tersendiri. Client lain, seperti aplikasi seluler, memanggil alamat Nest secara langsung, dan hanya memerlukan konfigurasi [CORS](/security/cors) jika dijalankan di browser pada origin lain.
