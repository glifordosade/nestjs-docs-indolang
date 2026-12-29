### Berpindah dari Laravel

Nest memberi pengembang Laravel kelengkapan yang sama di Node.js dan TypeScript, sebagai package first-party: sign-in, policy, email, queue, penyimpanan berkas, dan lainnya. Service provider menjadi module, Form Request menjadi validation pipe, serta Sanctum, Fortify, policy, mailable, disk, terjemahan, job, dan scheduler memiliki padanan yang dikelola oleh tim inti Nest. Yang berubah adalah bahasanya, TypeScript, runtime-nya, Node.js, dan satu kebiasaan: Nest dibagi menjadi beberapa package yang Anda instal dan impor.

Jika Anda mencari framework seperti Laravel untuk Node.js, atau alternatif Laravel untuk tim TypeScript, halaman ini memetakan konsep Laravel ke padanannya di Nest, dengan kode singkat secara berdampingan. Halaman ini diakhiri dengan [hal yang berbeda](/migrating/laravel#apa-yang-berbeda), yang lebih penting daripada sintaksisnya. Untuk daftar lengkap package first-party, lihat [Batteries included](/faq/batteries-included).

#### Sekilas

| Laravel | Nest | Baca selengkapnya |
| --- | --- | --- |
| `laravel new`, `composer run dev` | `nest new`, `npm run start:dev` | [Langkah pertama](/first-steps) |
| Perintah Artisan `make:*`, `tinker` | `nest generate`, REPL | [Penggunaan CLI](/cli/usages), [REPL](/recipes/repl) |
| Service container dan service provider | Module dan provider | [Module](/modules), [Provider](/providers) |
| Route dan controller | Controller dengan route decorator | [Controller](/controllers) |
| Middleware | Middleware, guard, dan interceptor | [Middleware](/middleware) |
| Form Request | Pipe, dengan Zod atau class-validator | [Validasi](/application/validation) |
| API resource | Objek biasa, atau `ClassSerializerInterceptor` | [Serialisasi](/application/serialization) |
| Eloquent dan migrasi | Drizzle atau TypeORM, beserta alat migrasinya | [Drizzle](/data/drizzle), [TypeORM](/data/typeorm) |
| Sanctum, Fortify, Socialite | `@nestjs/authentication` | [Autentikasi](/security/authentication) |
| Gate dan policy | `@nestjs/authorization` | [Otorisasi](/security/authorization) |
| Rate limiting | `@nestjs/throttler` | [Rate limiting](/security/rate-limiting) |
| `config/` dan `.env` | `@nestjs/config` | [Konfigurasi](/application/configuration) |
| Exception handler | Exception filter | [Exception filter](/exception-filters) |
| Queue dan job | `@nestjs/bullmq` | [Queue](/application/queues) |
| Scheduler, `onOneServer()` | `@nestjs/schedule`, dengan `@nestjs/locks` | [Penjadwalan tugas](/application/task-scheduling) |
| Mail dan mailable | `@nestjs/mail` | [Mail](/application/mail) |
| Storage dan disk Flysystem | `@nestjs/storage` | [Penyimpanan berkas](/application/file-storage) |
| Lokalisasi | `@nestjs/i18n` | [Internasionalisasi](/application/i18n) |
| Cache | `@nestjs/cache-manager` | [Caching](/data/caching) |
| Event dan listener | `@nestjs/event-emitter` | [Event](/application/events) |
| Broadcasting, Reverb | Gateway | [Gateway](/websockets/gateways) |
| Facade `Http` | `@nestjs/http-client` | [HTTP client](/application/http-client) |
| Pest, PHPUnit | `@nestjs/testing` dengan Vitest | [Pengujian](/fundamentals/testing) |
| Telescope, Pulse, Nightwatch | NestJS Observe | [Observability](/observability/overview) |
| Blade | View engine dan `@Render()` | [Model-View-Controller](/http/mvc) |
| Package komunitas untuk webhook, workflow, dan dokumentasi API | `@nestjs/webhooks`, `@nestjs/workflows`, `@nestjs/swagger`, dan lainnya | [Melampaui bawaan Laravel](/migrating/laravel#melampaui-bawaan-laravel) |

#### Memulai proyek

`laravel new` membuat aplikasi, dan `composer run dev` menjalankan `php artisan serve`, queue worker, dan Vite. Nest CLI membuat proyek dan menghasilkan kode, seperti yang dilakukan perintah `make:*` pada Artisan:

```bash
$ npm i -g @nestjs/cli
$ nest new orders-api
$ cd orders-api
$ nest generate resource orders
```

`npm run start:dev` menjalankan aplikasi dan memulai ulang saat berkas berubah. Queue worker dan scheduled job berjalan di proses yang sama, jadi tidak ada perintah kedua. `nest generate resource orders` membuat module dengan controller, service, DTO, dan berkas pengujian, mirip dengan `make:model Order -crR`. `php artisan tinker` menjadi [REPL](/recipes/repl), tempat setiap provider tersedia: `await get(OrdersService).findOne(...)`.

#### Service provider menjadi module

Aplikasi Laravel menemukan controller, policy, dan listener-nya berdasarkan konvensi, dan service provider mendaftarkan binding di dalam container. Aplikasi Nest adalah pohon **module**, dan masing-masing mencantumkan isinya:

```typescript
@@filename(orders/orders.module)
import { Module } from '@nestjs/common';
import { PaymentsModule } from '../payments/payments.module.js';
import { OrderPolicy } from './order.policy.js';
import { OrdersController } from './orders.controller.js';
import { OrdersRepository } from './orders.repository.js';
import { OrdersService } from './orders.service.js';

@Module({
  imports: [PaymentsModule],
  controllers: [OrdersController],
  providers: [OrdersService, OrdersRepository, OrderPolicy],
})
export class OrdersModule {}
```

Root module, `AppModule`, mengimpor module fitur. Tidak ada yang ditemukan secara otomatis: controller yang tidak tercantum tidak melayani route apa pun. Kode dikelompokkan berdasarkan fitur, bukan jenis: controller, service, dan policy pesanan berada bersama di `src/orders`, bukan di `app/Http/Controllers` dan `app/Policies`.

##### Binding dan dependency injection

Sebuah service provider mengikat interface ke sebuah implementasi:

```php
// app/Providers/AppServiceProvider.php
public function register(): void
{
    $this->app->bind(PaymentGateway::class, StripePaymentGateway::class);
}
```

Interface TypeScript tidak ada saat runtime, jadi Nest mengikat abstract class atau token sebagai gantinya. Module melakukan apa yang dilakukan `bind()`, dan mengekspor binding tersebut ke module yang mengimpornya:

```typescript
@@filename(payments/payments.module)
import { Module } from '@nestjs/common';
import { PaymentGateway } from './payment-gateway.js';
import { StripePaymentGateway } from './stripe-payment-gateway.js';

@Module({
  providers: [{ provide: PaymentGateway, useClass: StripePaymentGateway }],
  exports: [PaymentGateway],
})
export class PaymentsModule {}
```

Constructor injection kemudian bekerja seperti di Laravel, dan setiap provider adalah singleton secara default. Lihat [Custom provider](/fundamentals/custom-providers).

Nest tidak memiliki facade. `Mail::to()`, `Cache::get()`, dan `Storage::disk()` menjadi mailer, cache, dan disk yang diinjeksikan ke class yang menggunakannya, dan pengujian menggantinya dengan menyediakan nilai lain.

#### Route dan controller

Sebuah API Laravel mendaftarkan resource controller di `routes/api.php`:

```php
// routes/api.php
Route::apiResource('orders', OrderController::class)
    ->only(['index', 'store', 'show', 'destroy'])
    ->middleware('auth:sanctum');
```

Controller menerima pesanan yang di-bind dengan route model dan mengotorisasinya:

```php
// app/Http/Controllers/OrderController.php
public function show(Order $order)
{
    Gate::authorize('view', $order);

    return new OrderResource($order);
}

public function destroy(Order $order)
{
    Gate::authorize('cancel', $order);
    $this->orders->cancel($order);

    return response()->noContent();
}
```

Di Nest, sebuah **controller** mendeklarasikan route-nya dengan decorator, jadi tidak ada berkas route:

```typescript
@@filename(orders/orders.controller)
import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
} from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { Can } from '@nestjs/authorization';
import type { User } from '../users/user.js';
import {
  createOrderSchema,
  type CreateOrderDto,
} from './create-order.schema.js';
import { OrdersService } from './orders.service.js';

@Controller('orders')
@Can.Anyone() // OrdersService checks each order against OrderPolicy
export class OrdersController {
  constructor(private readonly ordersService: OrdersService) {}

  @Get()
  findAll(@CurrentUser() user: User) {
    return this.ordersService.findForUser(user);
  }

  @Get(':id')
  findOne(@CurrentUser() user: User, @Param('id', ParseUUIDPipe) id: string) {
    return this.ordersService.findOne(user, id);
  }

  @Post()
  create(
    @CurrentUser() user: User,
    @Body({ schema: createOrderSchema }) dto: CreateOrderDto,
  ) {
    return this.ordersService.place(user, dto);
  }

  @Delete(':id')
  @HttpCode(204)
  cancel(@CurrentUser() user: User, @Param('id', ParseUUIDPipe) id: string) {
    return this.ordersService.cancel(user, id);
  }
}
```

Perbedaannya:

- `@Controller('orders')` adalah prefix URL, dan setiap method decorator menambahkan path. Parameter route ditulis `:id`. `app.setGlobalPrefix('api')` menambahkan prefix yang diberikan Laravel pada `routes/api.php`.
- Tidak ada resource route dan tidak ada nama route. Keempat method di atas adalah apa yang didaftarkan `Route::apiResource()`, ditulis secara eksplisit.
- Tidak ada route model binding. Pipe seperti `ParseUUIDPipe` memeriksa parameter, dan service memuat record serta melempar `NotFoundException` jika tidak ada, seperti yang dilakukan `findOrFail()`.
- Handler mengembalikan body sebagai JSON. `POST` menjawab `201` secara default; `@HttpCode()` mengubahnya.
- Dengan `@nestjs/authentication`, setiap route memerlukan pengguna yang sudah masuk kecuali ditandai `@Public()`, sehingga `auth:sanctum` adalah default. `@CurrentUser()` adalah `$request->user()`. `@Can.Anyone()` dijelaskan di [Gate dan policy](/migrating/laravel#gate-dan-policy).

##### Middleware, guard, dan interceptor

Middleware Laravel membungkus request, dan sebagian di antaranya, seperti `auth` dan `can`, menentukan apakah controller dijalankan. Nest membagi peran tersebut ke dalam komponen yang dijalankan dengan urutan berikut:

| Nest | Waktu dijalankan | Padanan Laravel |
| --- | --- | --- |
| [Middleware](/middleware) | Sebelum routing, dengan request dan response mentah | Middleware global |
| [Guard](/guards) | Setelah routing, untuk menentukan apakah handler dijalankan | Middleware `auth`, `can`, `throttle` |
| [Interceptor](/interceptors) | Di sekitar handler, dengan akses ke hasilnya | Middleware yang mengubah response |
| [Pipe](/pipes) | Pada setiap argumen, sebelum handler | Form Requests |
| [Exception filter](/exception-filters) | Ketika salah satu di atas melempar exception | Callback `render()` milik exception handler |

#### Form Requests menjadi validation pipe

Sebuah Form Request menyimpan aturan-aturan untuk suatu request:

```php
// app/Http/Requests/StoreOrderRequest.php
public function rules(): array
{
    return [
        'items' => ['required', 'array', 'min:1'],
        'items.*.product_id' => ['required', 'uuid', 'exists:products,id'],
        'items.*.quantity' => ['required', 'integer', 'between:1,20'],
        'note' => ['nullable', 'string', 'max:500'],
    ];
}
```

Di Nest, input divalidasi oleh **pipe**. Deskripsikan body menggunakan library [Standard Schema](https://standardschema.dev/) seperti Zod, dan tipe parameter akan disimpulkan dari schema tersebut:

```typescript
@@filename(orders/create-order.schema)
import { z } from 'zod';

export const createOrderSchema = z.object({
  items: z
    .array(
      z.object({
        productId: z.uuid(),
        quantity: z.int().min(1).max(20),
      }),
    )
    .min(1),
  note: z.string().max(500).nullish(),
});

export type CreateOrderDto = z.infer<typeof createOrderSchema>;
```

Controller meneruskannya melalui opsi `schema` pada `@Body()`, dan satu baris di `main.ts`, yaitu `app.useGlobalPipes(new StandardSchemaValidationPipe())`, mengaktifkan validasi untuk seluruh aplikasi. Ada tiga hal yang bekerja berbeda:

- **Statusnya adalah 400, bukan 422.** Properti `message` pada response mencantumkan setiap aturan yang gagal, masing-masing diawali dengan path field tersebut.
- **Schema memeriksa bentuk data, bukan database.** Tidak ada aturan `exists` atau `unique`: service yang memeriksa hal tersebut.
- **Otorisasi tidak berada di dalam request.** Method `authorize()` milik Form Request menjadi pemeriksaan policy.

Jika Anda lebih menyukai class, tulis DTO dengan decorator [class-validator](https://github.com/typestack/class-validator) dan ikat `ValidationPipe` sebagai gantinya. Lihat [Validasi](/application/validation).

> warning **Peringatan** Tipe TypeScript tidak ada saat runtime, sehingga anotasi tipe saja tidak memvalidasi apa pun. Tanpa validation pipe, `@Body() dto: CreateOrderDto` akan menerima JSON apa pun yang dikirim oleh klien.

API resource tidak memiliki padanan langsung: method `toArray()` milik resource menjadi fungsi yang memetakan baris data ke objek biasa, atau query yang hanya memilih kolom-kolom tersebut. Lihat [Serialisasi](/application/serialization).

#### Eloquent menjadi Drizzle atau TypeORM

Nest mengintegrasikan ORM pilihan Anda melalui package resmi. Halaman ini menampilkan [Drizzle](/data/drizzle), di mana schema ditulis dalam TypeScript dan query terbaca seperti SQL, serta [TypeORM](/data/typeorm), di mana model berupa class ber-decorator; [Sequelize](/data/sequelize) dan [Mongoose](/data/mongodb) juga memiliki package masing-masing. Keduanya bukan active record: baris data adalah objek biasa, dan query dijalankan melalui database yang diinjeksikan.

Sebuah migration Laravel:

```php
// database/migrations/2026_11_30_000000_create_orders_table.php
Schema::create('orders', function (Blueprint $table) {
    $table->uuid('id')->primary();
    $table->foreignUuid('user_id')->constrained()->cascadeOnDelete();
    $table->enum('status', ['pending', 'paid', 'shipped'])->default('pending');
    $table->integer('total_cents');
    $table->timestamps();
});
```

Dengan Drizzle, tabel dideklarasikan sekali dalam TypeScript, dan migration dihasilkan dari deklarasi tersebut:

```typescript
@@filename(database/schema)
import { integer, pgEnum, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';

export const users = pgTable('users', {
  id: uuid().primaryKey().defaultRandom(),
  email: text().notNull().unique(),
});

export const orderStatus = pgEnum('order_status', ['pending', 'paid', 'shipped']);

export const orders = pgTable('orders', {
  id: uuid().primaryKey().defaultRandom(),
  userId: uuid('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  status: orderStatus().notNull().default('pending'),
  totalCents: integer('total_cents').notNull(),
  createdAt: timestamp('created_at').notNull().defaultNow(),
  updatedAt: timestamp('updated_at').notNull().defaultNow(),
});

export type Order = typeof orders.$inferSelect;
```

`make:migration` dan `migrate` menjadi `npx drizzle-kit generate`, yang menulis migration SQL dari perubahan pada schema, serta `npx drizzle-kit migrate`. Dengan TypeORM, `migration:generate` dan `migration:run` melakukan hal yang sama. Tidak ada yang diisi secara konvensi: `timestamps()` adalah dua kolom yang Anda deklarasikan dan perbarui sendiri. Lihat [Migrations](/data/drizzle#migrasi).

`DrizzleModule.forRootAsync()` mendaftarkan database satu kali di root module, dan query dijalankan melaluinya. `$user->orders()->latest()->get()` dan `Order::find($id)` menjadi:

```typescript
@@filename(orders/orders.repository)
import { Injectable } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { desc, eq } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { orders } from '../database/schema.js';

@Injectable()
export class OrdersRepository {
  constructor(@InjectDrizzle() private readonly db: NodePgDatabase) {}

  findForUser(userId: string) {
    return this.db
      .select()
      .from(orders)
      .where(eq(orders.userId, userId))
      .orderBy(desc(orders.createdAt));
  }

  async findById(id: string) {
    const [order] = await this.db.select().from(orders).where(eq(orders.id, id));
    return order;
  }
}
```

Sebuah query dijalankan saat di-await, dan tidak ada lazy loading: `$order->user` tidak memiliki padanan yang menjalankan query pada akses pertama, sehingga masalah N+1 tidak dapat bersembunyi di dalam template. Muat baris terkait menggunakan join atau relational query milik Drizzle seperti yang dilakukan `with()`, dan gunakan `db.transaction()` di tempat Anda biasanya menggunakan `DB::transaction()`. Lihat [Relasi](/data/drizzle#relasi).

#### Masuk (Sign-in): Sanctum dan Fortify

Laravel membagi proses masuk ke dalam Sanctum, Fortify, dan Socialite. `@nestjs/authentication` mencakup semuanya dalam satu package, dan menyerahkan tabel pengguna kepada Anda:

- **Pengguna berada di tabel Anda.** Package ini tidak pernah membacanya: credential provider Anda sendiri yang memuat pengguna berdasarkan id, seperti Eloquent user provider.
- **Kata sandi** di-hash menggunakan `PasswordHasher` dengan scrypt sesuai parameter OWASP, sementara default Laravel adalah bcrypt. `needsRehash()` bekerja seperti `Hash::needsRehash()`.
- **Sesi** disimpan di sisi server dalam cookie `HttpOnly`. `SignInService.signIn()` adalah gabungan `Auth::login()` dan `session()->regenerate()` dalam satu panggilan.
- **Alur kerja Fortify** berupa service yang Anda panggil dari controller Anda sendiri: verifikasi email, tautan reset kata sandi, dan autentikasi dua faktor TOTP dengan kode pemulihan, ditambah magic link.
- **Token Sanctum** menjadi access token berumur pendek dengan refresh token yang berotasi untuk aplikasi seluler, serta [API key](/security/authentication#terbitkan-api-key-untuk-mitra) yang dibuat dan dicabut oleh pengguna, seperti personal access token. Seperti Sanctum, package ini hanya menyimpan hash SHA-256 dari setiap key.
- **Provider Socialite** menjadi provider OpenID Connect dengan preset `google()`, `github()`, dan `microsoft()`.

Fortify mendaftarkan route-nya untuk Anda. Dengan `@nestjs/authentication`, Anda menulis controller sendiri, dan package ini yang melakukan pemeriksaan:

```typescript
@@filename(auth/auth.controller)
import { Body, Controller, HttpCode, Post, UnauthorizedException } from '@nestjs/common';
import { Public, SignInService } from '@nestjs/authentication';
import { signInSchema, type SignInDto } from './auth.schemas.js';
import { CredentialsService } from './credentials.service.js';

@Public()
@Controller('auth')
export class AuthController {
  constructor(
    private readonly credentialsService: CredentialsService,
    private readonly signInService: SignInService,
  ) {}

  @Post('sign-in')
  @HttpCode(200)
  async signIn(@Body({ schema: signInSchema }) body: SignInDto) {
    const user = await this.credentialsService.verify(body.email, body.password);
    if (!user) {
      throw new UnauthorizedException('Invalid email or password');
    }
    const { session } = await this.signInService.signIn(user.id, { method: 'password' });
    return { mfaRequired: session.mfa === 'pending' };
  }
}
```

`CredentialsService` adalah milik Anda: service ini memeriksa kata sandi menggunakan `PasswordHasher`, seperti yang dilakukan `Auth::attempt()`. Jika Fortify memublikasikan migration-nya, package ini menyimpan sesi dan token di database Anda melalui store yang Anda implementasikan berdasarkan interface-nya. Bab [Autentikasi](/security/authentication) membangun setiap alur di atas langkah demi langkah.

##### Gate dan policy

Policy Laravel dipetakan hampir satu banding satu. Sebuah policy dengan filter `before()`:

```php
// app/Policies/OrderPolicy.php
public function before(User $user, string $ability): bool|null
{
    return $user->is_admin ? true : null;
}

public function view(User $user, Order $order): bool
{
    return $user->id === $order->user_id;
}

public function cancel(User $user, Order $order): bool
{
    return $user->id === $order->user_id && $order->status === 'pending';
}
```

Policy yang sama untuk `@nestjs/authorization`, berupa class yang method-nya adalah **ability**:

```typescript
@@filename(orders/order.policy)
import { Policy, type PolicyBefore } from '@nestjs/authorization';
import type { Order } from '../database/schema.js';
import type { User } from '../users/user.js';

@Policy()
export class OrderPolicy implements PolicyBefore<User> {
  // Admins pass every check of this policy.
  before(user: User | null) {
    if (user?.roles.includes('admin')) {
      return true;
    }
  }

  view(user: User, order: Order) {
    return order.userId === user.id;
  }

  cancel(user: User, order: Order) {
    return order.userId === user.id && order.status === 'pending';
  }
}
```

`Gate::authorize('view', $order)` menjadi `authorize()` pada `AuthorizationService` yang diinjeksikan. Tanpa route model binding, service memuat pesanan terlebih dahulu:

```typescript
@@filename(orders/orders.service)
async findOne(user: User, id: string) {
  const order = await this.ordersRepository.findById(id);
  if (!order) {
    throw new NotFoundException();
  }
  await this.authorizationService.authorize(OrderPolicy, 'view', user, order);
  return order;
}
```

- `authorize()` melempar error ketika policy menolak, yang mengembalikan `403`, atau `401` untuk tamu. `can()` mengembalikan `true` atau `false`, seperti `$user->can()`.
- Pemeriksaan yang tidak memerlukan data, seperti ability `create` yang hanya menerima pengguna, dipasang pada route sebagai `@Can(OrderPolicy, 'create')`, seperti middleware `can`. Nama ability diperiksa tipenya.
- Berbeda dengan Laravel, authorization guard **menolak secara default**: route yang tidak mendeklarasikan pemeriksaan melalui `@Can()`, `@Can.Anyone()`, atau `@Public()` akan ditutup. Itulah sebabnya `OrdersController` mendeklarasikan `@Can.Anyone()` dan melakukan pemeriksaan di dalam service.

Lihat [Otorisasi](/security/authorization).

`RateLimiter::for()` dan middleware `throttle` menjadi `@nestjs/throttler`: batas bernama di `ThrottlerModule.forRoot()`, `ThrottlerGuard` global, dan `@Throttle()` per route. Lihat [Rate limiting](/security/rate-limiting), dan [Batasi laju proses masuk](/security/authentication#batasi-laju-rate-limit-proses-masuk) untuk pembatasan login seperti pada Fortify.

#### Konfigurasi dan error

`@nestjs/config` membaca berkas `.env` dan variabel lingkungan, memvalidasinya dengan schema sehingga `DATABASE_URL` yang hilang akan menghentikan aplikasi saat startup, dan menggantikan `config()` dengan `ConfigService` yang dapat diinjeksikan. Lihat [Konfigurasi](/application/configuration).

`abort(404)` menjadi pelemparan `NotFoundException`, dan subclass lain dari `HttpException` menjadi JSON error response dengan status masing-masing; exception lainnya menjadi `500`. Callback `render()` milik exception handler menjadi **exception filter**, yaitu class dengan decorator `@Catch()`. Lihat [Exception filter](/exception-filters).

#### Queue dan job

Sebuah job Laravel adalah class dengan method `handle()` yang dikirimkan (dispatch) ke sebuah queue:

```php
// app/Jobs/GenerateInvoice.php
class GenerateInvoice implements ShouldQueue
{
    use Queueable;

    public function __construct(public Order $order) {}

    public function handle(InvoiceRenderer $renderer): void
    {
        // ...
    }
}

GenerateInvoice::dispatch($order);
```

`@nestjs/bullmq` membagi class job menjadi dua. Class processor menangani job pada queue tersebut, dan job itu sendiri berupa data biasa:

```typescript
@@filename(invoices/invoice.processor)
import { Processor, WorkerHost } from '@nestjs/bullmq';
import type { Job } from 'bullmq';
import { InvoiceRenderer } from './invoice-renderer.js';

@Processor('invoices')
export class InvoiceProcessor extends WorkerHost {
  constructor(private readonly renderer: InvoiceRenderer) {
    super();
  }

  async process(job: Job<{ orderId: string }>) {
    await this.renderer.render(job.data.orderId);
  }
}
```

Sebuah service menambahkan job ke queue yang diinjeksikannya, seperti yang dilakukan `dispatch()`:

```typescript
@@filename(orders/orders.service)
// constructor(@InjectQueue('invoices') private readonly invoices: Queue) {}
await this.invoices.add('generate', { orderId: order.id }, { attempts: 5 });
```

- **Teruskan id, bukan model.** Data job berformat JSON, dan tidak ada mekanisme yang memuat ulang model secara otomatis seperti pada queued job Laravel: processor memuat apa yang dibutuhkannya.
- **Percobaan ulang (retry) adalah opsi job**: `attempts`, `backoff`, dan `delay`.
- **BullMQ berjalan di atas Redis**, atau di atas PostgreSQL melalui opsi `backendFactory`, sebagaimana aplikasi Laravel baru mengantrekan job di dalam database. Lihat [Queue](/application/queues).
- **Worker berjalan di dalam proses aplikasi**, atau di proses terpisah yang menjalankan module yang sama.

Untuk apa yang ditampilkan Horizon, [NestJS Observe](/observability/overview) mencatat waktu tunggu, waktu eksekusi, jumlah percobaan, dan kegagalan setiap job sebagai layanan terkelola.

#### Penjadwalan

Scheduler Laravel berada di `routes/console.php` dan dijalankan dari satu entri cron:

```php
// routes/console.php
Schedule::job(new ExportInvoices)
    ->dailyAt('02:00')
    ->onOneServer()
    ->withoutOverlapping();
```

Di Nest, `@Cron()` dari `@nestjs/schedule` dipasang pada method milik provider mana pun, dan jadwal berjalan di dalam aplikasi. `@OnOneInstance()` dan `@WithoutOverlapping()` dari `@nestjs/locks` melakukan apa yang dilakukan `onOneServer()` dan `withoutOverlapping()`:

```typescript
@@filename(invoices/invoice-export.job)
import { Injectable } from '@nestjs/common';
import { OnOneInstance, WithoutOverlapping } from '@nestjs/locks';
import { Cron } from '@nestjs/schedule';

@Injectable()
export class InvoiceExportJob {
  @Cron('0 2 * * *', { name: 'invoice-export' })
  @OnOneInstance({ key: 'invoices:nightly-export' })
  @WithoutOverlapping()
  async exportInvoices() {
    // ...
  }
}
```

Laravel mengambil lock ini dari cache store. `@nestjs/locks` mengambilnya dari store yang Anda implementasikan pada database atau Redis Anda, seperti yang ditunjukkan pada [Simpan lock di database Anda](/reliability/locks#simpan-lock-di-database-anda). Lihat [Penjadwalan tugas](/application/task-scheduling).

#### Mail

Sebuah mailable Laravel memiliki envelope dan konten:

```php
// app/Mail/OrderShipped.php
class OrderShipped extends Mailable
{
    use Queueable, SerializesModels;

    public function __construct(public Order $order) {}

    public function envelope(): Envelope
    {
        return new Envelope(subject: 'Your order has shipped');
    }

    public function content(): Content
    {
        return new Content(view: 'mail.orders.shipped');
    }
}
```

Class mail dari `@nestjs/mail` mengembalikan subjek, nama template, dan nilai-nilai yang dibaca template tersebut dari satu method `render()`:

```typescript
@@filename(notifications/order-shipped.mail)
import { Injectable } from '@nestjs/common';
import type { Mailable } from '@nestjs/mail';
import type { Order } from '../database/schema.js';

@Injectable()
export class OrderShippedMail implements Mailable<{ order: Order }> {
  render({ order }: { order: Order }) {
    return {
      subject: 'Your order has shipped',
      template: 'order-shipped',
      context: { order },
    };
  }
}
```

`Mail::to($user)->send(new OrderShipped($order))` menjadi panggilan pada `Mailer` yang diinjeksikan, dan tipe `data` berasal dari class mail tersebut:

```typescript
@@filename(orders/orders.service)
await this.mailer.send(OrderShippedMail, {
  to: { name: customer.name, address: customer.email },
  data: { order },
});
```

- **Template** adalah berkas HTML dalam sintaks bergaya Handlebars tanpa logika yang melakukan escape pada setiap nilai.
- **Transport**: SMTP, Resend, Postmark, SendGrid, dan Amazon SES, ditambah transport file dan log untuk pengembangan.
- **`Mail::fake()`** menjadi `InMemoryMailTransport`, yang method `assertSent()`-nya mencari email berdasarkan penerima atau class mail.
- **Email dalam antrean dan `afterCommit()`.** Kirim dari sebuah job, atau gunakan [`@nestjs/outbox`](/reliability/outbox) yang menyimpan pesan dalam transaksi yang sama dengan pesanan dan mengirimnya setelah commit, lengkap dengan percobaan ulang.

Lihat [Mail](/application/mail).

#### Berkas dan terjemahan

Disk Flysystem di Laravel menjadi **disk** dari `@nestjs/storage`: folder lokal, S3, atau penyimpanan yang kompatibel dengan S3 seperti R2. `Storage::put()` menjadi `put()`, dan `temporaryUrl()` menjadi `signedUrl()`:

```typescript
@@filename(invoices/invoices.service)
import { Injectable } from '@nestjs/common';
import { InjectDisk, StorageDisk } from '@nestjs/storage';

@Injectable()
export class InvoicesService {
  constructor(@InjectDisk('private') private readonly files: StorageDisk) {}

  async store(orderId: string, pdf: Buffer) {
    const key = `invoices/${orderId}.pdf`;
    await this.files.put(key, pdf, { contentType: 'application/pdf' });
    return this.files.signedUrl(key, { expiresIn: '15m' });
  }
}
```

Disk lokal menandatangani URL-nya sendiri, sehingga `signedUrl()` dapat berfungsi di lingkungan pengembangan tanpa S3, dan `Storage::fake()` menjadi `InMemoryDisk`. Lihat [Penyimpanan berkas](/application/file-storage).

`lang/en/orders.php` menjadi katalog JSON per locale dan namespace, dengan placeholder dalam tanda kurung kurawal tunggal serta bentuk jamak bernamai:

```json
@@filename(i18n/en/orders.json)
{
  "notFound": "Order #{id} was not found.",
  "items": {
    "one": "{count} item",
    "other": "{count} items"
  }
}
```

`__('orders.not_found', ['id' => $id])` menjadi `t()` pada `I18nService` yang diinjeksi. Key diberi tipe dari katalog bahasa Inggris, sehingga key yang salah ketik akan gagal dikompilasi:

```typescript
@@filename(orders/orders.service)
throw new NotFoundException(this.i18n.t('orders.notFound', { args: { id } }));
```

Bentuk jamak mengikuti aturan masing-masing bahasa, dan locale ditentukan per request, dari `Accept-Language`, parameter query, cookie, atau bahasa tersimpan milik pengguna. Lihat [Internasionalisasi](/application/i18n).

#### Cache, event, broadcasting, dan HTTP

- **Cache**: `@nestjs/cache-manager` menyediakan cache yang dapat diinjeksi dengan `get()`, `set()`, dan `del()`, baik di memori maupun di Redis. TTL dinyatakan dalam milidetik, bukan detik. Lihat [Caching](/data/caching).
- **Event**: `OrderShipped::dispatch($order)` dan `handle()` pada listener menjadi `emit()` dan sebuah method yang diberi decorator `@OnEvent('order.shipped')`, dari `@nestjs/event-emitter`. Tidak ada model event: pancarkan event dari service yang menyimpan baris tersebut. Lihat [Event](/application/events).
- **Broadcasting**: Reverb dan broadcast event menjadi [gateway](/websockets/gateways), server WebSocket di dalam aplikasi, dengan Socket.IO atau `ws`. Guard autentikasi dan `@CurrentUser()` juga berfungsi di gateway.

Facade `Http` menjadi `@nestjs/http-client`, yang dibangun di atas `fetch` di Node.js. `Http::withToken($key)->get(...)` menjadi client bernamai yang didaftarkan dalam sebuah module dengan URL dasar, header, dan timeout-nya, lalu diinjeksi di tempat ia digunakan:

```typescript
@@filename(shipping/shipping-rates.service)
import { Injectable } from '@nestjs/common';
import { HttpClient, InjectHttpClient } from '@nestjs/http-client';

interface Rate {
  service: string;
  cents: number;
}

@Injectable()
export class ShippingRatesService {
  constructor(@InjectHttpClient('carrier') private readonly carrier: HttpClient) {}

  async rates(zip: string) {
    const { data } = await this.carrier.get<Rate[]>('/rates', { query: { zip } });
    return data;
  }
}
```

Berbeda dengan `Http`, client ini mencoba ulang request `GET`, `PUT`, dan `DELETE` hingga 3 percobaan secara default, dan melempar error pada response non-2xx. `Http::fake()` menjadi stub `fetch` yang diteruskan ke `HttpClientModule.forRoot()` di dalam pengujian. Lihat [HTTP client](/application/http-client).

#### Pengujian

Di mana feature test Pest memanggil `getJson()` pada seluruh aplikasi, pengujian Nest membangun module pengujian dengan bagian yang sedang diuji, menempatkan tiruan sebagai pengganti dependensinya, dan mengirim request menggunakan [Supertest](https://github.com/ladjs/supertest). Pengujian ini hanya membuat controller dengan service tiruan:

```typescript
@@filename(orders/orders.controller.spec)
import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { vi } from 'vitest';
import { OrdersController } from './orders.controller.js';
import { OrdersService } from './orders.service.js';

describe('OrdersController', () => {
  let app: INestApplication;
  const ordersService = { findForUser: vi.fn() };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [OrdersController],
      providers: [{ provide: OrdersService, useValue: ordersService }],
    }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
  });

  afterAll(() => app.close());

  it('lists orders', async () => {
    ordersService.findForUser.mockResolvedValue([]);
    await request(app.getHttpServer()).get('/orders').expect(200, []);
  });
});
```

Untuk seluruh aplikasi, impor `AppModule` dan ganti provider menggunakan `overrideProvider()`. Tidak ada `RefreshDatabase` maupun `actingAs()`: arahkan `DATABASE_URL` ke basis data pengujian, terapkan migrasi terlebih dahulu, lalu masuk melalui route sign-in Anda. Proyek baru menggunakan [Vitest](https://vitest.dev/), yang `describe()` dan `it()`-nya terbaca sangat mirip dengan Pest. Lihat [Pengujian](/fundamentals/testing).

#### Pemantauan dan perintah

[NestJS Observe](/observability/overview) menggantikan Pulse dan Nightwatch: trace untuk request dan job hingga ke class dan method, serta error lengkap dengan stack trace dan log-nya. `nest new` menyiapkan SDK-nya, dan dasbornya merupakan layanan terkelola dengan paket gratis. Tidak ada dasbor lokal seperti Telescope.

Perintah Artisan, atau seeder, menjadi skrip yang menjalankan module aplikasi tanpa server HTTP, yaitu sebuah [aplikasi standalone](/standalone-applications): `NestFactory.createApplicationContext(AppModule)`, lalu `app.get(CartsService).closeStale()`. Untuk argumen, opsi, dan teks bantuan, gunakan [nest-commander](/recipes/nest-commander).

#### Melampaui bawaan Laravel

Beberapa package pihak pertama mencakup kebutuhan yang biasanya dipenuhi aplikasi Laravel dengan package komunitas atau kodenya sendiri: [webhook](/http/webhooks) yang ditandatangani, dicoba ulang, dan diverifikasi, [workflow](/reliability/workflows) tahan lama yang langkah-langkahnya bertahan melewati restart, [transactional outbox](/reliability/outbox), [kunci idempotensi](/reliability/idempotency), [percobaan ulang dan circuit breaker](/reliability/resilience), [distributed lock](/reliability/locks), [dokumen OpenAPI](/openapi/introduction) yang dibangun dari controller Anda, [GraphQL](/graphql/quick-start), [transport microservice](/microservices/basics) untuk Kafka, RabbitMQ, NATS, dan gRPC, serta package [AI](/ai/overview) dan [MCP](/mcp/overview). Lihat [Batteries included](/faq/batteries-included) untuk daftar lengkapnya.

#### Frontend, admin, dan penagihan

Nest adalah framework backend, sehingga beberapa bagian Laravel dipetakan ke hal lain:

- **Blade, Livewire, dan Inertia.** Nest merender halaman di sisi server menggunakan view engine seperti Handlebars dan `@Render()`, sebagaimana ditunjukkan di [Model-View-Controller](/http/mvc). Sebagian besar aplikasi Nest adalah API di balik frontend terpisah, seperti [Next.js](/recipes/nextjs).
- **Nova.** Tim menggunakan panel admin yang membaca basis data, atau halaman internal di frontend mereka sendiri.
- **Cashier.** Panggil SDK penyedia pembayaran Anda, lalu terima webhook-nya dengan `@nestjs/webhooks`, seperti yang dilakukan pada [tutorial pembayaran](/tutorials/payments-webhooks).
- **Notifications.** Email, gateway, dan baris basis data masing-masing tersedia sebagai package pihak pertama, dan sebuah service kecil buatan Anda sendiri memilih saluran per pengguna, seperti yang dilakukan `via()`.
- **Starter kit.** `nest new` membuat sebuah API; `@nestjs/authentication` menyediakan fitur masuk, dan frontend Anda menyediakan tampilannya.

#### Apa yang berbeda

Pemetaan di atas berlaku untuk struktur. Berikut adalah perbedaan yang mengubah cara Anda menulis kode.

**Aplikasi tetap berada di memori.** Di bawah PHP-FPM, Laravel melakukan bootstrap untuk setiap request. Aplikasi Nest dijalankan satu kali dan melayani setiap request dari proses yang sama, seperti di bawah Octane. Sebuah provider adalah singleton yang dipakai bersama oleh semua request, jadi simpan data per-request di dalam parameter, bukan pada `this`.

**Satu proses melayani banyak request sekaligus.** Node.js menjalankan kode Anda pada satu thread, dan selagi sebuah request menunggu basis data, request lainnya berjalan. `await` yang terlupa tidak memblokir: kode terus berlanjut sebelum query selesai. Pekerjaan berat CPU di dalam handler akan menghambat semua request lainnya, jadi pindahkan ke sebuah [queue](/application/queues), dan jalankan beberapa proses atau container untuk memanfaatkan beberapa core.

**Tidak ada request global, tidak ada facade.** Tidak ada helper `request()` atau `auth()`. Teruskan pengguna ke service, atau baca state per-request dari `AsyncLocalStorage`, yang mengikuti request melewati setiap `await`. Lihat [Async local storage](/recipes/async-local-storage).

**Semuanya dihubungkan secara eksplisit.** Laravel menemukan policy, listener, dan service provider package secara otomatis. Di Nest, tidak ada yang dikonfigurasi hanya karena sebuah package terpasang: apa yang dilakukan aplikasi saat dijalankan dapat dibaca dari module-nya.

**Fitur bawaan merupakan package terpisah.** Setiap package pihak pertama dipasang secara terpisah, sehingga proyek hanya membawa apa yang digunakannya. [Batteries included](/faq/batteries-included) mencantumkan semuanya.

**Pilih ORM yang dikuasai tim Anda.** Eloquent adalah bagian dari Laravel, dan setiap package Laravel mengasumsikannya. Package Nest yang menyimpan state, seperti penyimpanan sesi dan penyimpanan lock, bekerja melalui interface store kecil, sehingga dapat berjalan di atas Drizzle, TypeORM, atau apa pun yang Anda pilih.

**Decorator dan tipe.** `@Controller()` dan `@Injectable()` memainkan peran atribut PHP seperti `#[Fillable]`: keduanya mencatat metadata yang dibaca oleh framework. Tipe hanya ada pada waktu kompilasi, sehingga body request atau data job adalah apa pun yang dikirim, dan hanya [validation pipe](/application/validation) atau sebuah schema yang memeriksanya saat runtime.

**Angka adalah double.** JavaScript tidak memiliki tipe desimal, jadi simpan nilai uang dalam satuan sen bilangan bulat.

**ES module dan npm.** Package Nest 12 adalah ES module, dan sebuah proyek mengimpor berkas lokal dengan ekstensi `.js`, bahkan dari berkas `.ts`, karena itulah nama berkas hasil kompilasinya. npm dan `package.json` menggantikan Composer dan `composer.json`. Lihat [ESM packages](/migration-guide#esm-packages).
