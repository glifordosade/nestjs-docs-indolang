### Beralih dari FastAPI

Nest akan terasa lebih dekat dengan FastAPI dibandingkan sebagian besar framework Node.js lainnya: route dideklarasikan dengan decorator, body request divalidasi terhadap schema, dependensi diinjeksi, API bersifat async dari ujung ke ujung, dan dokumen OpenAPI dihasilkan dari kode. Yang berubah adalah bahasanya, yaitu TypeScript, dan bentuk kodenya. FastAPI adalah sekumpulan fungsi yang mendeklarasikan dependensinya sebagai parameter; Nest adalah sekumpulan class, yang dikelompokkan ke dalam module, yang menerima dependensinya di dalam constructor. Sign-in, izin, konfigurasi, background job, dan lainnya berasal dari package pihak pertama.

Halaman ini memetakan konsep FastAPI ke padanan Nest-nya, dengan kode singkat secara berdampingan. Halaman ini ditutup dengan [apa yang berbeda](/migrating/fastapi#apa-yang-berbeda), yang lebih penting daripada sintaksisnya.

#### Sekilas

| FastAPI | Nest | Baca lebih lanjut |
| --- | --- | --- |
| `uvicorn main:app --reload` | `npm run start:dev` | [Langkah pertama](/first-steps) |
| `APIRouter` dan `include_router()` | Controller, dikelompokkan ke dalam module | [Controllers](/controllers), [Modules](/modules) |
| Operasi path: `@router.get()`, `@router.post()` | Decorator route: `@Get()`, `@Post()` | [Controllers](/controllers) |
| Model request Pydantic | Schema pada `@Body()`, dengan Zod atau library Standard Schema lainnya | [Validation](/application/validation) |
| `response_model` | `StandardSchemaSerializerInterceptor` | [Serialization](/application/serialization) |
| `Depends()` | Provider, diinjeksi ke dalam constructor | [Providers](/providers) |
| Dependensi yang membaca request | Guard, pipe, dan parameter decorator | [Guards](/guards), [Custom decorators](/custom-decorators) |
| Dependensi dengan `yield` | Lifecycle hook, atau request-scoped provider | [Lifecycle events](/fundamentals/lifecycle-events) |
| `app.dependency_overrides` | `overrideProvider()` di dalam testing module | [Testing](/fundamentals/testing) |
| `HTTPException`, `@app.exception_handler()` | `HttpException`, exception filter | [Exception filters](/exception-filters) |
| Middleware, `CORSMiddleware` | Middleware, `app.enableCors()` | [Middleware](/middleware), [CORS](/security/cors) |
| `OAuth2PasswordBearer`, `Security()` dengan scope | `@nestjs/authentication` dan `@nestjs/authorization` | [Authentication](/security/authentication), [Authorization](/security/authorization) |
| pydantic-settings `BaseSettings` | `@nestjs/config` | [Configuration](/application/configuration) |
| SQLAlchemy atau SQLModel, dan Alembic | Drizzle atau TypeORM, dan tool migrasinya | [Drizzle](/data/drizzle), [TypeORM](/data/typeorm) |
| `BackgroundTasks`, Celery, ARQ | `@nestjs/bullmq` | [Queues](/application/queues) |
| `lifespan` | `onModuleInit()`, `onApplicationShutdown()` | [Lifecycle events](/fundamentals/lifecycle-events) |
| `StreamingResponse`, server-sent events | Async generator, `@Sse()` | [Streaming responses](/http/streaming-responses), [Server-Sent Events](/http/server-sent-events) |
| `@app.websocket()` | Gateway | [Gateways](/websockets/gateways) |
| `/docs` dan `/openapi.json` | `@nestjs/swagger` | [OpenAPI](/openapi/introduction) |
| `TestClient` | `@nestjs/testing` dan Supertest | [Testing](/fundamentals/testing) |

#### Memulai proyek

Proyek FastAPI sering kali berawal dari satu `main.py`. Nest CLI menghasilkan proyek dengan root module, controller, service, dan pengujian:

```bash
$ npm i -g @nestjs/cli
$ nest new orders-api
$ cd orders-api
$ npm run start:dev
```

`npm run start:dev` memulai ulang aplikasi ketika file berubah, seperti `uvicorn --reload`. `nest generate resource orders` menambahkan module dengan controller, service, DTO, dan file pengujian. Lihat [Penggunaan CLI](/cli/usages).

Titik masuknya adalah `main.ts`, yang membuat aplikasi—tugas `app = FastAPI()` sekaligus perintah `uvicorn`:

```typescript
@@filename(main)
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  await app.listen(process.env.PORT ?? 3000);
}
await bootstrap();
```

#### Router menjadi controller dan module

Router FastAPI mengelompokkan operasi path di bawah sebuah prefix, dan aplikasi menyertakannya:

```python
# orders/router.py
router = APIRouter(prefix="/orders", tags=["orders"])

@router.get("/{order_id}", response_model=OrderOut)
async def get_order(
    order_id: UUID,
    user: User = Depends(get_current_user),
    orders: OrdersService = Depends(get_orders_service),
):
    order = await orders.find_one(user, order_id)
    if order is None:
        raise HTTPException(status_code=404, detail="Order not found")
    return order

@router.post("", status_code=201, response_model=OrderOut)
async def create_order(
    body: CreateOrder,
    user: User = Depends(get_current_user),
    orders: OrdersService = Depends(get_orders_service),
):
    return await orders.place(user, body)

# main.py
app.include_router(orders.router)
```

Di Nest, router adalah class **controller**. Prefix ditempatkan pada `@Controller()`, setiap method adalah operasi path, dan dependensi yang dibutuhkan oleh setiap operasi diinjeksi sekali ke dalam constructor:

```typescript
@@filename(orders/orders.controller)
import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
} from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import type { User } from '../users/user.js';
import { createOrderSchema, type CreateOrder } from './create-order.schema.js';
import { OrdersService } from './orders.service.js';

@Controller('orders')
export class OrdersController {
  constructor(private readonly ordersService: OrdersService) {}

  @Get(':id')
  findOne(@CurrentUser() user: User, @Param('id', ParseUUIDPipe) id: string) {
    return this.ordersService.findOne(user, id);
  }

  @Post()
  create(
    @CurrentUser() user: User,
    @Body({ schema: createOrderSchema }) body: CreateOrder,
  ) {
    return this.ordersService.place(user, body);
  }
}
```

Controller didaftarkan di dalam sebuah **module**, bersama provider yang digunakannya. Root module mengimpor module fitur, sebagaimana `include_router()` menambahkan router:

```typescript
@@filename(orders/orders.module)
import { Module } from '@nestjs/common';
import { OrdersController } from './orders.controller.js';
import { OrdersService } from './orders.service.js';

@Module({
  controllers: [OrdersController],
  providers: [OrdersService],
})
export class OrdersModule {}
```

Perbedaannya:

- Parameter route ditulis `:id`, di mana FastAPI menaruh namanya di dalam kurung kurawal. Anotasi tipe pada parameter tidak mengonversinya: parameter route dan query datang sebagai string, dan pipe seperti `ParseUUIDPipe` atau `ParseIntPipe` mengonversi dan memeriksanya.
- Handler `POST` menjawab `201 Created` secara default, dan setiap method lainnya `200 OK`. `@HttpCode()` mengubahnya, sebagaimana `status_code`.
- `raise HTTPException(404)` menjadi `throw new NotFoundException()`, biasanya di dalam service. Lihat [Exceptions](/migrating/fastapi#exception).
- `@CurrentUser()` berasal dari `@nestjs/authentication`, yang juga menutup setiap route dari request anonim secara default. Lihat [Security](/migrating/fastapi#keamanan).
- Untuk menambahkan prefix ke setiap route dalam sebuah module, sebagaimana `include_router(prefix=...)`, gunakan [`RouterModule`](/recipes/router-module), atau `app.setGlobalPrefix('api')` untuk seluruh aplikasi.

#### Model Pydantic menjadi schema

FastAPI memvalidasi body request terhadap model Pydantic pada signature fungsi:

```python
# orders/schemas.py
class OrderItem(BaseModel):
    product_id: UUID
    quantity: int = Field(ge=1, le=20)

class CreateOrder(BaseModel):
    items: list[OrderItem] = Field(min_length=1)
    note: str | None = Field(default=None, max_length=500)
```

Padanan terdekat di Nest adalah library [Standard Schema](https://standardschema.dev/) seperti Zod. Schema melakukan validasi saat runtime, dan tipe TypeScript disimpulkan darinya, sebagaimana model Pydantic menjalankan keduanya:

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
  note: z.string().max(500).optional(),
});

export type CreateOrder = z.infer<typeof createOrderSchema>;
```

Controller di atas meneruskan schema dengan opsi `schema` pada `@Body()`. Ikat `StandardSchemaValidationPipe` sekali untuk seluruh aplikasi, maka setiap parameter yang memiliki schema akan divalidasi:

```typescript
@@filename(main)
app.useGlobalPipes(new StandardSchemaValidationPipe());
```

Body yang tidak valid mendapat `400 Bad Request` yang mencantumkan setiap aturan yang gagal, di mana FastAPI menjawab `422`. Valibot dan ArkType bekerja dengan cara yang sama. Jika Anda lebih menyukai class, DTO dengan decorator [class-validator](https://github.com/typestack/class-validator) dan `ValidationPipe` adalah alternatifnya. Lihat [Validation](/application/validation).

> warning **Peringatan** Ini adalah perubahan terbesar bagi pengembang FastAPI. FastAPI melakukan validasi karena anotasi tipe. Di TypeScript, anotasi tipe hanya ada saat kompilasi: `@Body() body: CreateOrder` tanpa schema menerima JSON apa pun yang dikirim klien tanpa diperiksa. Validasi hanya terjadi di tempat Anda meneruskan schema (atau menggunakan class DTO dengan `ValidationPipe`).

##### Model response

`response_model` menyaring apa yang dikembalikan oleh sebuah path operation, sehingga field seperti hash kata sandi tidak pernah keluar dari API. Nest melakukan hal yang sama dengan `StandardSchemaSerializerInterceptor`. Schema response berfungsi sebagai allowlist: `z.object()` membuang setiap property yang tidak dideklarasikannya:

```typescript
@@filename(orders/orders.controller)
import {
  SerializeOptions,
  StandardSchemaSerializerInterceptor,
  UseInterceptors,
} from '@nestjs/common';
import { orderResponseSchema } from './order-response.schema.js';

@Controller('orders')
@UseInterceptors(StandardSchemaSerializerInterceptor)
export class OrdersController {
  // constructor as above

  @Get(':id')
  @SerializeOptions({ schema: orderResponseSchema })
  findOne(@CurrentUser() user: User, @Param('id', ParseUUIDPipe) id: string) {
    return this.ordersService.findOne(user, id);
  }
}
```

Ketika handler mengembalikan array, schema tersebut diterapkan pada setiap elemen. Tanpa interceptor, nilai kembalian handler dikirim sebagai JSON apa adanya. Lihat [Serialisasi berbasis schema](/application/serialization#serialisasi-berbasis-schema).

#### Depends menjadi dependency injection

`Depends()` adalah dependency injection milik FastAPI. Sebuah fungsi mendeklarasikan apa yang dibutuhkannya sebagai parameter, dan FastAPI memanggil fungsi-fungsi dependensi pada setiap request. Di Nest, dependensi tersebut adalah **provider**: class yang ditandai dengan `@Injectable()`, dibuat sekali saat aplikasi dimulai, dan diteruskan ke constructor yang memintanya.

```python
# orders/service.py
class OrdersService:
    def __init__(self, db: AsyncSession, mailer: Mailer):
        self.db = db
        self.mailer = mailer

def get_orders_service(
    db: AsyncSession = Depends(get_db),
    mailer: Mailer = Depends(get_mailer),
) -> OrdersService:
    return OrdersService(db, mailer)
```

Di Nest, class mendeklarasikan dependensinya di dalam constructor, dan tidak ada hal lain yang diperlukan. Tidak ada fungsi factory, tidak ada `Depends()` di setiap route:

```typescript
@@filename(orders/orders.service)
import { Injectable } from '@nestjs/common';
import { Mailer } from '@nestjs/mail';
import { OrdersRepository } from './orders.repository.js';

@Injectable()
export class OrdersService {
  constructor(
    private readonly ordersRepository: OrdersRepository,
    private readonly mailer: Mailer,
  ) {}
}
```

Nest membaca tipe parameter constructor dan menemukan provider untuk masing-masing parameter tersebut. Sebuah provider terlihat di dalam module-nya sendiri, dan di module lain ketika module-nya mencantumkannya di `exports` serta module lain tersebut menambahkan module ini ke `imports`. Lihat [Provider](/providers) dan [Module](/modules).

Karena provider dibuat sekali, tempat inilah yang digunakan untuk hal-hal yang disimpan FastAPI di variabel global tingkat module atau di `app.state`: pool basis data, klien HTTP, klien model. Hal-hal yang bergantung pada request ditempatkan di tempat lain:

| Dependensi FastAPI yang... | Di Nest |
| --- | --- |
| Membangun layanan atau klien | Sebuah provider, diinjeksikan ke constructor |
| Membaca pengguna saat ini dari token atau cookie | `@nestjs/authentication`, dengan `@CurrentUser()` |
| Menolak request, seperti pemeriksaan izin | Sebuah [guard](/guards), atau policy dengan `@Can()` |
| Mengurai atau memeriksa satu parameter | Sebuah [pipe](/pipes) |
| Mengekstrak nilai dari request | Sebuah [custom parameter decorator](/custom-decorators) |
| Membuka dan menutup sesuatu per request, dengan `yield` | Sebuah [interceptor](/interceptors), atau [request-scoped provider](/fundamentals/injection-scopes) |
| Membuka dan menutup sesuatu selama masa aktif aplikasi | Sebuah provider dengan `onModuleInit()` dan `onApplicationShutdown()` |

`get_db()` klasik dengan `yield` biasanya tidak memerlukan padanan. Sebuah module basis data, seperti `DrizzleModule`, menyimpan connection pool selama masa aktif aplikasi, dan setiap query mengambil koneksi darinya lalu mengembalikannya. Request-scoped provider memang tersedia, tetapi Nest membuatnya—beserta semua yang menginjeksikannya—kembali pada setiap request, jadi gunakan hanya untuk kasus yang benar-benar membutuhkannya. Lihat [Cakupan injeksi](/fundamentals/injection-scopes).

#### Exception

`HTTPException` menjadi `HttpException` dan subclass-nya, seperti `NotFoundException`, `ConflictException`, dan `ForbiddenException`. Lemparkan di mana saja, baik di controller maupun jauh di dalam layanan, dan Nest akan mengubahnya menjadi response JSON beserta statusnya. Exception lainnya akan menjadi `500`.

`@app.exception_handler()` menjadi sebuah **exception filter**. `@Catch()` menyebutkan class exception yang ditanganinya:

```typescript
@@filename(common/order-not-found.filter)
import {
  Catch,
  type ArgumentsHost,
  type ExceptionFilter,
} from '@nestjs/common';
import { OrderNotFoundError } from '../orders/order-not-found.error.js';

@Catch(OrderNotFoundError)
export class OrderNotFoundFilter implements ExceptionFilter {
  catch(exception: OrderNotFoundError, host: ArgumentsHost) {
    const response = host.switchToHttp().getResponse();
    response.status(404).json({ detail: exception.message });
  }
}
```

Daftarkan dengan `app.useGlobalFilters()`, atau sebagai provider `APP_FILTER` ketika filter tersebut menginjeksi provider lain. Lihat [Exception filter](/exception-filters).

#### Middleware dan CORS

`@app.middleware("http")` menjadi middleware Nest, yang menerima request dan response sebelum routing. Di sekitar handler, Nest memiliki tempat yang lebih spesifik yang dijalankan dalam urutan berikut: [guard](/guards) menentukan apakah handler dijalankan, [interceptor](/interceptors) membungkusnya dan melihat hasilnya, dan [pipe](/pipes) memeriksa setiap argumen. Lihat [Lifecycle request](/faq/request-lifecycle).

`CORSMiddleware` menjadi satu pemanggilan di `main.ts`:

```typescript
@@filename(main)
app.enableCors({ origin: ['https://shop.example.com'], credentials: true });
```

Lihat [CORS](/security/cors).

#### Keamanan

FastAPI memberi Anda blok bangunan dasar: `OAuth2PasswordBearer` membaca bearer token, dan dependensi `get_current_user` yang Anda tulis akan mendekodenya dan memuat pengguna. Melakukan hashing kata sandi, menerbitkan token, dan menyimpan sesi diserahkan kepada library yang Anda pilih. `@nestjs/authentication` sudah menyediakan bagian-bagian tersebut:

- **Setiap route tertutup** sejak saat module didaftarkan. `@Public()` membuka sebuah route. FastAPI justru sebaliknya: sebuah route bersifat publik hingga ia bergantung pada `get_current_user`.
- **`@CurrentUser()`** menginjeksikan pengguna, sama seperti yang dilakukan `Depends(get_current_user)`.
- **Provider kredensial** membaca bearer token, session cookie, atau API key, lalu memuat pengguna melalui kode Anda. Pengguna disimpan di tabel Anda sendiri: package ini meminta data pengguna berdasarkan id.
- **`TokenService`** menerbitkan access token berumur pendek dan refresh token yang berotasi, serta **`PasswordHasher`** melakukan hashing kata sandi dengan scrypt: tugas-tugas yang pada aplikasi FastAPI diserahkan kepada library seperti PyJWT dan passlib.
- Sesi sisi server, verifikasi email, tautan reset kata sandi, autentikasi dua faktor TOTP, magic link, OpenID Connect, dan API key sudah termasuk di dalamnya.

Lihat [Autentikasi](/security/authentication).

Scope OAuth2 pada `Security()` memeriksa apa yang diizinkan oleh sebuah token. `@nestjs/authorization` memeriksa apa yang boleh dilakukan pengguna dengan **policy**: class yang method-nya mengambil keputusan berdasarkan pengguna dan sering kali juga datanya:

```typescript
@@filename(orders/order.policy)
import { Policy } from '@nestjs/authorization';
import type { User } from '../users/user.js';
import type { Order } from './order.js';

@Policy()
export class OrderPolicy {
  view(user: User | null, order: Order) {
    if (!user) {
      return false;
    }
    return user.roles.includes('staff') || order.customerId === user.id;
  }

  refund(user: User | null) {
    return !!user?.roles.includes('staff');
  }
}
```

Pemeriksaan yang hanya membutuhkan pengguna diletakkan pada route, dengan `@Can(OrderPolicy, 'refund')`. Pemeriksaan yang membutuhkan data diletakkan di dalam layanan setelah data dimuat, dengan `AuthorizationService.authorize(OrderPolicy, 'view', user, order)`, yang akan melempar exception ketika policy menolak. Guard otorisasi akan menolak route yang tidak mendeklarasikan pemeriksaan apa pun. Lihat [Otorisasi](/security/authorization).

#### Pengaturan menjadi konfigurasi

Class pydantic-settings membaca variabel lingkungan dan memvalidasinya:

```python
# settings.py
class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env")
    database_url: PostgresDsn
    openai_api_key: SecretStr
    debug: bool = False
```

`@nestjs/config` melakukan hal yang sama dengan schema, dan menghentikan aplikasi saat startup ketika sebuah variabel tidak ada atau tidak valid:

```typescript
@@filename(app.module)
import { ConfigModule } from '@nestjs/config';
import { z } from 'zod';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      validationSchema: z.object({
        DATABASE_URL: z.url(),
        OPENAI_API_KEY: z.string().min(1),
        DEBUG: z.stringbool().default(false),
      }),
    }),
  ],
})
export class AppModule {}
```

Jika kode FastAPI memanggil `Depends(get_settings)`, provider Nest menginjeksi `ConfigService` dan memanggil `get()`, atau `getOrThrow()` untuk nilai yang wajib ada. Lihat [Konfigurasi](/application/configuration).

#### Basis data dan migrasi

Nest tidak memiliki ORM bawaan. [Drizzle](/data/drizzle), yang schema-nya berupa TypeScript dan query-nya terbaca seperti SQL, adalah padanan terdekat untuk SQLAlchemy Core dan expression language-nya. [TypeORM](/data/typeorm), dengan class entity ber-decorator, lebih dekat ke SQLModel. `revision --autogenerate` milik Alembic menjadi `npx drizzle-kit generate`, yang menulis migrasi SQL dari perubahan pada schema, dan `upgrade head` menjadi `npx drizzle-kit migrate`.

Basis data didaftarkan sekali dan diinjeksikan di tempat yang membutuhkannya:

```typescript
@@filename(orders/orders.repository)
import { Injectable } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, eq } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { orders } from '../database/schema.js';

@Injectable()
export class OrdersRepository {
  constructor(@InjectDrizzle() private readonly db: NodePgDatabase) {}

  async findForCustomer(id: string, customerId: string) {
    const [order] = await this.db
      .select()
      .from(orders)
      .where(and(eq(orders.id, id), eq(orders.customerId, customerId)));
    return order;
  }
}
```

Sebagian besar driver basis data Node.js bersifat asynchronous, sehingga jarang ada pilihan antara varian sync dan async seperti halnya pada SQLAlchemy. `node:sqlite` dan `better-sqlite3` untuk SQLite adalah pengecualian: query-nya memblokir event loop. Transaksi berupa callback, `this.db.transaction(async (tx) => ...)`, yang melakukan commit saat berhasil dan rollback saat melempar exception. Lihat [Transaksi Drizzle](/data/drizzle#transaksi-drizzle).

#### Pekerjaan latar belakang dan lifespan

`BackgroundTasks` menjalankan sebuah fungsi setelah response dikirim, di dalam proses yang sama. Di Node.js, Anda bisa melakukan hal yang sama dengan tidak melakukan await pada sebuah promise, tetapi pekerjaan tersebut akan hilang jika proses berhenti, dan error yang terjadi tidak memiliki tujuan. Kirimkan ke antrean (queue) sebagai gantinya. `@nestjs/bullmq` menjalankan job di atas Redis, lengkap dengan retry, dan juga menggantikan peran Celery atau ARQ:

```typescript
@@filename(invoices/invoice.processor)
import { Processor, WorkerHost } from '@nestjs/bullmq';
import type { Job } from 'bullmq';

@Processor('invoices')
export class InvoiceProcessor extends WorkerHost {
  async process(job: Job<{ orderId: string }>) {
    // ...
  }
}
```

Sebuah layanan menambahkan job ke antrean yang diinjeksikannya, menggantikan pemanggilan `background_tasks.add_task()` di kode FastAPI:

```typescript
@@filename(orders/orders.service)
// constructor(@InjectQueue('invoices') private readonly invoices: Queue) {}
await this.invoices.add('generate', { orderId: order.id });
```

Lihat [Antrean](/application/queues). Job terjadwal menggunakan `@Cron()` dari `@nestjs/schedule`. Lihat [Penjadwalan tugas](/application/task-scheduling).

Context manager `lifespan` menjadi lifecycle hook pada provider mana pun: `onModuleInit()` berjalan saat startup sebelum aplikasi mulai mendengarkan koneksi, dan `onApplicationShutdown()` berjalan saat shutdown setelah `app.enableShutdownHooks()` dipanggil di `main.ts`. Lihat [Event lifecycle](/fundamentals/lifecycle-events).

#### Streaming dan server-sent event

`StreamingResponse` dengan async generator menjadi handler yang merupakan async generator. Setiap nilai yang di-yield dikirim segera setelah klien dapat menerimanya:

```typescript
@@filename(chat/chat.controller)
@Get('story')
async *story() {
  for await (const token of this.llm.stream('Tell me a story')) {
    yield token;
  }
}
```

Handler juga dapat mengembalikan `ReadableStream`, atau web `Response`, seperti yang dikembalikan oleh `toTextStreamResponse()` milik AI SDK. Untuk server-sent event, `@Sse()` mengirimkan setiap nilai dari sebuah `Observable` sebagai event. Lihat [Streaming response](/http/streaming-responses) dan [Server-Sent Events](/http/server-sent-events).

#### WebSocket

`@app.websocket()` menjadi sebuah **gateway**: class yang method-nya menangani pesan, dengan Socket.IO atau library `ws`. Gateway adalah provider, sehingga dapat menginjeksi layanan, dan guard, pipe, serta interceptor bekerja pada gateway sama seperti pada route. Lihat [Gateway](/websockets/gateways).

#### Backend AI

Banyak aplikasi FastAPI melayani model bahasa. Di Nest, `@nestjs/ai` mendaftarkan model berdasarkan nama dan menginjeksi `AiService`, lengkap dengan retry, timeout, model fallback, dan jawaban yang divalidasi oleh schema, di atas AI SDK, sehingga Claude, GPT, Gemini, dan provider lainnya dapat digunakan. Method provider yang ditandai `@AgentFunction()` menjadi tool yang dipanggil model, melalui guard dan pipe yang sama dengan route Anda. `@nestjs/mcp` menyajikan method yang sama sebagai server MCP. Lihat [AI](/ai/overview), [MCP](/mcp/overview), dan [tutorial backend chat AI](/tutorials/ai-chat-backend).

#### OpenAPI

FastAPI menyajikan `/docs` dan `/openapi.json` tanpa perlu penyiapan. Di Nest, dokumen tersebut berasal dari `@nestjs/swagger`, dan Anda menyiapkannya di `main.ts`:

```typescript
@@filename(main)
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';

const config = new DocumentBuilder().setTitle('Orders API').build();
SwaggerModule.setup('docs', app, () =>
  SwaggerModule.createDocument(app, config),
);
```

Swagger UI kemudian tersedia di `/docs`. Schema Zod yang diteruskan ke `@Body()`, `@Query()`, dan `@Param()` menjadi request body dan parameter dokumen tersebut, dan [plugin CLI](/openapi/cli-plugin) membaca class DTO serta tipe kembalian dari kode sumber TypeScript, sehingga sebagian besar route tidak memerlukan decorator tambahan. Response didokumentasikan dengan `@ApiResponse()` dan shorthand-nya apabila plugin tidak dapat menyimpulkannya. Lihat [OpenAPI](/openapi/introduction).

#### Pengujian

`TestClient` dengan `app.dependency_overrides` menjadi testing module dengan `overrideProvider()`, dan [Supertest](https://github.com/ladjs/supertest) untuk mengirim request:

```typescript
@@filename(test/orders.e2e-spec)
import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { vi } from 'vitest';
import { AppModule } from '../src/app.module.js';
import { OrdersRepository } from '../src/orders/orders.repository.js';

describe('Orders', () => {
  let app: INestApplication;
  const ordersRepository = { findForCustomer: vi.fn() };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(OrdersRepository)
      .useValue(ordersRepository)
      .compile();
    app = moduleRef.createNestApplication();
    await app.init();
  });

  afterAll(() => app.close());

  it('answers 404 for an unknown order', async () => {
    ordersRepository.findForCustomer.mockResolvedValue(undefined);
    await request(app.getHttpServer())
      .get('/orders/7c9e6679-7425-40de-944b-e07fc1f90ae7')
      .expect(404);
  });
});
```

`overrideProvider()` menggantikan sebuah provider di mana pun ia diinjeksikan, sama seperti entri di `dependency_overrides` menggantikan sebuah dependensi. Proyek baru menggunakan [Vitest](https://vitest.dev/) sebagai test runner, menggantikan pytest. Lihat [Pengujian](/fundamentals/testing).

#### Apa yang berbeda

Pemetaan di atas berlaku untuk struktur. Berikut adalah perbedaan yang mengubah cara Anda menulis kode.

**Tipe tidak melakukan validasi.** FastAPI dan Pydantic membaca anotasi tipe saat runtime, sehingga tipe parameter sekaligus menjadi validasinya. Tipe TypeScript dihapus saat kode dikompilasi. Tipe tersebut memeriksa kode Anda, bukan datanya: request body, parameter query, baris database, atau pesan antrean adalah apa pun yang dikirim, hingga sebuah schema memeriksanya.

**Dependensi diselesaikan sekali, bukan per request.** FastAPI memanggil fungsi dependensi pada setiap request. Nest membuat provider-nya saat aplikasi dimulai, dan meneruskan instance yang sama ke setiap request. Itu lebih hemat, dan artinya sebuah provider tidak boleh menyimpan state per-request di dalam field-nya. Nilai per-request berasal dari parameter handler, dari `@CurrentUser()`, atau dari `AsyncLocalStorage`. Lihat [Async local storage](/recipes/async-local-storage).

**Class dan module, bukan fungsi.** Aplikasi FastAPI dapat tetap berupa sekumpulan fungsi datar. Nest mengharapkan controller dan provider sebagai class, yang dikelompokkan ke dalam module yang mencantumkan apa yang dimilikinya dan apa yang diekspornya. Strukturnya memang lebih banyak di awal, dan itulah yang membuat aplikasi besar tetap mudah dinavigasi.

**Tidak ada thread pool untuk kode sinkron.** FastAPI menjalankan operasi path `def` di dalam thread pool, sehingga kode pemblokiran tidak menghentikan event loop. Node.js tidak memiliki jalan keluar seperti itu: seluruh kode Anda berjalan di event loop, dan pekerjaan berat CPU, seperti mengubah ukuran gambar atau perulangan panjang, akan menghentikan setiap request di dalam proses tersebut. Pindahkan ke [antrean](/application/queues) atau worker thread. Menunggu I/O tidak akan menghentikan apa pun, kecuali drivernya bersifat sinkron.

**Satu proses per core.** `uvicorn --workers 4` memulai empat proses. Proses Node.js juga menggunakan satu core untuk kode Anda, jadi jalankan beberapa proses atau container di belakang load balancer.

**Angka adalah double.** `number` pada JavaScript adalah float 64-bit, dan tidak ada `Decimal`. Simpan nilai uang dalam sen bilangan bulat, atau gunakan library desimal dan tipe `numeric` dari database Anda, yang oleh sebagian besar driver dikembalikan sebagai string.

**ES module dan npm.** Package Nest 12 adalah ES module, dan proyek yang dibuat sebagai ESM mengimpor berkas lokal dengan ekstensi `.js`, bahkan dari berkas `.ts`, karena itulah nama berkas hasil kompilasinya. npm dan `package.json` menggantikan pip atau uv serta `pyproject.toml`, dan `tsc` atau [SWC](/recipes/swc) mengompilasi kode sebelum dijalankan. Lihat [ESM packages](/migration-guide#esm-packages).
