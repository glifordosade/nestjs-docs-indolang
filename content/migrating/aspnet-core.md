### Beralih dari ASP.NET Core

Nest dibangun di atas gagasan yang sudah akrab bagi pengembang ASP.NET Core: container dependency injection dengan lifetime, constructor injection, controller dengan attribute-routing, pipeline request dari middleware dan filter, serta opsi bertipe. Validasi, autentikasi, otorisasi, konfigurasi, background job, health check, dan OpenAPI berasal dari package pihak pertama. Yang berubah adalah bahasanya, TypeScript, dan runtime-nya, Node.js.

Halaman ini memetakan konsep ASP.NET Core ke padanannya di Nest, dengan kode singkat secara berdampingan. Halaman ini diakhiri dengan [apa yang berbeda](/migrating/aspnet-core#apa-yang-berbeda), yang lebih penting daripada sintaksisnya.

#### Sekilas pandang

| ASP.NET Core | Nest | Baca selengkapnya |
| --- | --- | --- |
| `Program.cs`, `WebApplication.CreateBuilder()` | `main.ts`, `NestFactory.create()` | [Langkah pertama](/first-steps) |
| `builder.Services.AddScoped<T>()` dan pendaftaran lainnya | Class `@Injectable()`, yang dicantumkan dalam `providers` pada module | [Providers](/providers) |
| Lifetime service: singleton, scoped, transient | Cakupan injeksi: `DEFAULT`, `REQUEST`, `TRANSIENT` | [Injection scopes](/fundamentals/injection-scopes) |
| Method ekstensi `AddXyz()` dari sebuah library | Dynamic module, seperti `ConfigModule.forRoot()` | [Dynamic modules](/fundamentals/dynamic-modules) |
| `[ApiController]`, `[Route]`, `[HttpGet]`, `[FromBody]` | `@Controller()`, `@Get()`, `@Body()` | [Controllers](/controllers) |
| Minimal APIs | Proyek satu file dengan `nest new --minimal` | [Proyek satu file](/cli/usages#proyek-satu-file) |
| Model binding dan validasi, Data Annotations, FluentValidation | Pipe, dengan DTO class-validator atau Standard Schema seperti Zod | [Validasi](/application/validation) |
| Middleware (`app.Use()`) | Middleware | [Middleware](/middleware) |
| Authorization filter, `[Authorize]` | Guard | [Guards](/guards) |
| Action filter, result filter, endpoint filter | Interceptor | [Interceptors](/interceptors) |
| Exception filter, `UseExceptionHandler()`, `IExceptionHandler` | Exception filter | [Exception filters](/exception-filters) |
| Authentication handler, ASP.NET Core Identity | `@nestjs/authentication` | [Autentikasi](/security/authentication) |
| Authorization policy, `IAuthorizationService` | `@nestjs/authorization` | [Otorisasi](/security/authorization) |
| `appsettings.json`, `IConfiguration`, `IOptions<T>` | `@nestjs/config` | [Konfigurasi](/application/configuration) |
| Entity Framework Core | `@nestjs/typeorm`, `@nestjs/drizzle`, dan ORM lainnya | [Data](/data/overview) |
| `IHostedService`, `BackgroundService` | Lifecycle hook, `@nestjs/schedule`, dan `@nestjs/bullmq` | [Penjadwalan tugas](/application/task-scheduling), [Queue](/application/queues) |
| `IHttpClientFactory`, typed client | `@nestjs/http-client` | [HTTP client](/application/http-client) |
| Polly | `@nestjs/resilience` | [Ketahanan](/reliability/resilience) |
| Health check (`AddHealthChecks()`, `MapHealthChecks()`) | `@nestjs/terminus` | [Health check](/reliability/terminus) |
| Swashbuckle, NSwag, `Microsoft.AspNetCore.OpenApi` | `@nestjs/swagger` | [OpenAPI](/openapi/introduction) |
| `ILogger<T>` | `Logger` dari `@nestjs/common` | [Logger](/application/logger) |
| `WebApplicationFactory<T>`, xUnit | `@nestjs/testing`, Supertest, dan Vitest | [Pengujian](/fundamentals/testing) |
| SignalR | Gateway, dengan Socket.IO atau `ws` | [Gateways](/websockets/gateways) |
| Service gRPC, MassTransit | `@nestjs/microservices` | [Microservices](/microservices/basics) |

#### Memulai proyek

`dotnet new webapi` menghasilkan proyek dengan sebuah `Program.cs`. Nest CLI melakukan hal yang sama:

```bash
$ npm i -g @nestjs/cli
$ nest new orders-api
```

Di ASP.NET Core, `Program.cs` mendaftarkan service dan membangun pipeline:

```csharp
// Program.cs
var builder = WebApplication.CreateBuilder(args);
builder.Services.AddControllers();
builder.Services.AddScoped<IOrdersService, OrdersService>();

var app = builder.Build();
app.MapControllers();
app.Run();
```

Di Nest, service didaftarkan di dalam **module**, dan `main.ts` membuat aplikasi dari root module:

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

`npm run start:dev` menjalankan aplikasi dan memulai ulang saat ada file yang berubah, seperti `dotnet watch`. `nest generate` (atau `nest g`) menambahkan module, controller, atau service beserta file pengujiannya, dan `nest g resource orders` menghasilkan seluruh slice CRUD. Lihat [Penggunaan CLI](/cli/usages).

#### Mendaftarkan service

ASP.NET Core mendaftarkan service pada `builder.Services`. Nest mendaftarkan **provider** di dalam sebuah module. Provider adalah class yang didekorasi dengan `@Injectable()`, dan ia menerima dependensinya melalui constructor, seperti di ASP.NET Core:

```csharp
// OrdersService.cs
public class OrdersService : IOrdersService
{
    private readonly OrdersRepository _ordersRepository;

    public OrdersService(OrdersRepository ordersRepository)
    {
        _ordersRepository = ordersRepository;
    }
}
```

```typescript
@@filename(orders/orders.service)
import { Injectable } from '@nestjs/common';
import { OrdersRepository } from './orders.repository.js';

@Injectable()
export class OrdersService {
  constructor(private readonly ordersRepository: OrdersRepository) {}
}
```

`private readonly` di dalam constructor mendeklarasikan dan menetapkan field dalam satu langkah, seperti primary constructor di C#.

```typescript
@@filename(orders/orders.module)
import { Module } from '@nestjs/common';
import { OrdersController } from './orders.controller.js';
import { OrdersRepository } from './orders.repository.js';
import { OrdersService } from './orders.service.js';

@Module({
  controllers: [OrdersController],
  providers: [OrdersService, OrdersRepository],
  exports: [OrdersService],
})
export class OrdersModule {}
```

ASP.NET Core memiliki satu koleksi service untuk seluruh aplikasi. Module di Nest juga merupakan sebuah batasan: sebuah provider hanya terlihat di dalam module-nya sendiri, kecuali module tersebut mencantumkannya di `exports` dan module lain menambahkan module tersebut ke `imports` miliknya. Module sebuah fitur adalah tempat di mana proyek ASP.NET Core akan meletakkan method ekstensi `AddOrders()`, kecuali bahwa apa yang tidak diekspornya akan tetap bersifat privat. Lihat [Modules](/modules).

Ketika sebuah dependensi tidak dapat diselesaikan, aplikasi gagal saat startup dengan error yang menyebutkan nama class, dependensi yang hilang, dan module-nya.

##### Interface dan keyed service

`AddScoped<IOrdersService, OrdersService>()` mendaftarkan sebuah class untuk sebuah interface. Interface TypeScript dihapus saat kompilasi, sehingga Nest tidak dapat melihatnya saat runtime. Gunakan **abstract class** sebagai kontraknya. Abstract class ada saat runtime, sehingga berfungsi sebagai token injeksi:

```typescript
@@filename(payments/payment-gateway)
export abstract class PaymentGateway {
  abstract charge(orderId: string, amountInCents: number): Promise<void>;
}
```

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

Class yang membutuhkannya mendeklarasikan `private readonly paymentGateway: PaymentGateway` di dalam constructor-nya. Keyed service, yang didaftarkan dengan `AddKeyedSingleton()` dan diinjeksikan dengan `[FromKeyedServices]`, menjadi token string atau `Symbol` yang diinjeksikan dengan `@Inject()`. Lihat [Interface dan abstract class](/fundamentals/custom-providers#interfaces-and-abstract-classes).

##### Factory

Pendaftaran yang membangun instance-nya sendiri, seperti `AddSingleton(sp => new S3Client(...))`, menjadi sebuah **factory provider**. `inject` mencantumkan provider yang diteruskan ke factory, secara berurutan:

```typescript
@@filename(storage/storage.module)
import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { S3Client } from '@aws-sdk/client-s3';

@Module({
  providers: [
    {
      provide: S3Client,
      useFactory: (config: ConfigService) =>
        new S3Client({ region: config.getOrThrow<string>('AWS_REGION') }),
      inject: [ConfigService],
    },
  ],
  exports: [S3Client],
})
export class StorageModule {}
```

Factory dapat bersifat `async`, dan Nest menunggunya sebelum membuat provider yang bergantung padanya. Lihat [Factory provider](/fundamentals/custom-providers#factory-providers-usefactory).

Library yang didaftarkan oleh ASP.NET Core dengan method ekstensi `AddXyz()` hadir sebagai **dynamic module** di Nest, yang diimpor dan dikonfigurasi di dalam sebuah module: `ConfigModule.forRoot()`, `TypeOrmModule.forRootAsync()`, `ScheduleModule.forRoot()`.

#### Lifetime

| ASP.NET Core | Nest |
| --- | --- |
| `AddSingleton()` | `Scope.DEFAULT`, yang merupakan nilai default |
| `AddScoped()` | `Scope.REQUEST` |
| `AddTransient()` | `Scope.TRANSIENT`: instance baru untuk setiap class yang menginjeksikannya |

Di ASP.NET Core Anda memilih lifetime untuk setiap service, dan scoped umum digunakan karena `DbContext` bersifat scoped. Di Nest, provider bersifat **singleton** kecuali dideklarasikan lain, dan itu adalah pilihan yang tepat untuk hampir semuanya. ORM client adalah singleton yang menyimpan connection pool, sehingga tidak ada konteks per-request yang perlu dibatasi cakupannya.

Provider berlingkup request juga berperilaku berbeda. Validasi cakupan ASP.NET Core, yang aktif secara default di lingkungan Development, menolak service scoped yang diinjeksikan ke dalam singleton (captive dependency). Sebaliknya, Nest menjadikan singleton tersebut berlingkup request juga, beserta semua yang berada di atasnya hingga controller, dan membuat seluruh rantainya kembali untuk setiap request. Ketika sebuah provider membutuhkan sesuatu dari request saat ini, seperti pengguna atau tenant, bacalah dari store `AsyncLocalStorage` alih-alih menjadikannya berlingkup request. `AsyncLocalStorage` mengalir melewati `await`, seperti `AsyncLocal<T>` di .NET, dan berperan seperti `IHttpContextAccessor`. Lihat [Async local storage](/recipes/async-local-storage).

#### Controller

Sebuah controller ASP.NET Core:

```csharp
// OrdersController.cs
[ApiController]
[Route("orders")]
public class OrdersController : ControllerBase
{
    private readonly IOrdersService _ordersService;

    public OrdersController(IOrdersService ordersService)
    {
        _ordersService = ordersService;
    }

    [HttpGet]
    public Task<List<Order>> FindAll([FromQuery] int page = 0) => _ordersService.FindAllAsync(page);

    [HttpGet("{id}")]
    public async Task<ActionResult<Order>> FindOne(string id)
    {
        var order = await _ordersService.FindOneAsync(id);
        return order is null ? NotFound() : order;
    }

    [HttpPost]
    public async Task<ActionResult<Order>> Create(CreateOrderRequest request)
    {
        var order = await _ordersService.CreateAsync(request);
        return CreatedAtAction(nameof(FindOne), new { id = order.Id }, order);
    }

    [HttpDelete("{id}")]
    public async Task<IActionResult> Remove(string id)
    {
        await _ordersService.RemoveAsync(id);
        return NoContent();
    }
}
```

Controller yang sama di Nest:

```typescript
@@filename(orders/orders.controller)
import { Body, Controller, Delete, Get, HttpCode, NotFoundException, Param, ParseIntPipe, Post, Query } from '@nestjs/common';
import { CreateOrderDto } from './create-order.dto.js';
import { OrdersService } from './orders.service.js';

@Controller('orders')
export class OrdersController {
  constructor(private readonly ordersService: OrdersService) {}

  @Get()
  findAll(@Query('page', new ParseIntPipe({ optional: true })) page = 0) {
    return this.ordersService.findAll(page);
  }

  @Get(':id')
  async findOne(@Param('id') id: string) {
    const order = await this.ordersService.findOne(id);
    if (!order) {
      throw new NotFoundException();
    }
    return order;
  }

  @Post()
  create(@Body() dto: CreateOrderDto) {
    return this.ordersService.create(dto);
  }

  @Delete(':id')
  @HttpCode(204)
  remove(@Param('id') id: string) {
    return this.ordersService.remove(id);
  }
}
```

Perbedaannya:

- Parameter route ditulis `:id`, sedangkan ASP.NET Core membungkus namanya dalam kurung kurawal.
- Setiap parameter menyebutkan sumbernya, dengan `@Body()`, `@Query()`, `@Param()`, atau `@Headers()`, sebagaimana `[FromBody]` dan `[FromQuery]`. Tidak ada konvensi sumber binding.
- Handler `POST` menjawab `201 Created` secara default, dan setiap method lainnya `200 OK`. `@HttpCode()` mengubahnya. Tidak ada `CreatedAtAction()`: atur header `Location` dengan `@Header()` saat Anda membutuhkannya.
- Tidak ada `ActionResult<T>`. Kembalikan body-nya, dan lempar exception untuk status error, seperti `throw new NotFoundException()`. Lihat [Exception HTTP bawaan](/exception-filters#exception-http-bawaan).
- Handler mengembalikan `Promise`, padanan dari `Task`, dan Nest menserialisasi hasilnya sebagai JSON dengan nama property camelCase, karena itulah nama-nama di kode TypeScript Anda.

Controller tersebut didaftarkan di `controllers` milik module-nya, yang menggantikan `AddControllers()` dan `MapControllers()`.

##### Minimal API

Nest tidak memiliki pendaftaran route berbasis lambda seperti `app.MapGet()`. Aplikasi Nest terkecil tetap berupa sebuah controller dan sebuah module, dan `nest new orders-api --minimal` membuatnya dalam satu berkas, `src/main.ts`. Aplikasi tersebut akan berkembang ke tata letak standar seiring Anda menambahkan module. Lihat [Proyek satu berkas](/cli/usages#proyek-satu-file).

#### Validasi

Dengan `[ApiController]`, model yang tidak valid menjawab `400` sebelum action dijalankan. Aturan berupa Data Annotations pada tipe request:

```csharp
// CreateOrderRequest.cs
public record CreateOrderRequest(
    [Required] string CustomerId,
    [Required, MinLength(1)] List<OrderItem> Items,
    [MaxLength(500)] string? Note);
```

Nest melakukan validasi dengan **pipe**. Padanan terdekatnya adalah `ValidationPipe` dengan class DTO yang property-nya memiliki decorator [class-validator](https://github.com/typestack/class-validator):

```typescript
@@filename(orders/create-order.dto)
import { Type } from 'class-transformer';
import { ArrayNotEmpty, IsNotEmpty, IsOptional, IsString, MaxLength, ValidateNested } from 'class-validator';
import { OrderItemDto } from './order-item.dto.js';

export class CreateOrderDto {
  @IsString()
  @IsNotEmpty()
  customerId: string;

  @ArrayNotEmpty()
  @ValidateNested({ each: true })
  @Type(() => OrderItemDto)
  items: OrderItemDto[];

  @IsOptional()
  @MaxLength(500)
  note?: string;
}
```

Ikat (bind) pipe tersebut sekali untuk seluruh aplikasi, yang memberikan perilaku seperti `[ApiController]` untuk setiap action:

```typescript
@@filename(main)
app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
```

`whitelist` menghapus property yang tidak dideklarasikan oleh DTO, dan `transform` mengubah body menjadi instance dari class DTO.

Jika Anda melakukan validasi dengan FluentValidation, yaitu aturan yang berada di kode alih-alih di property, padanan yang lebih dekat adalah library [Standard Schema](https://standardschema.dev/) seperti Zod, tempat tipe parameter disimpulkan dari schema. Ikat `StandardSchemaValidationPipe` secara global, dan teruskan schema melalui opsi `schema` dari `@Body()`:

```typescript
@@filename(orders/create-order.schema)
import { z } from 'zod';

export const createOrderSchema = z.object({
  customerId: z.string().min(1),
  items: z.array(z.object({ productId: z.string(), quantity: z.int().positive() })).min(1),
  note: z.string().max(500).optional(),
});

export type CreateOrderDto = z.infer<typeof createOrderSchema>;
```

```typescript
@@filename(orders/orders.controller)
@Post()
create(@Body({ schema: createOrderSchema }) dto: CreateOrderDto) {
  return this.ordersService.create(dto);
}
```

> warning **Peringatan** Tipe TypeScript tidak ada saat runtime, sehingga anotasi tipe saja tidak memvalidasi apa pun. Tanpa validation pipe, `@Body() dto: CreateOrderDto` menerima JSON apa pun yang dikirim klien. Ikat salah satu pipe secara global, seperti di atas.

Kedua pipe menjawab body yang tidak valid dengan `400 Bad Request` yang body-nya mencantumkan aturan yang gagal sebagai `message`, bukan dengan `ValidationProblemDetails`. Untuk menjawab dengan problem details, tulis exception filter, seperti di bawah ini. Lihat [Validasi](/application/validation).

#### Pipeline request

ASP.NET Core memiliki middleware dan, untuk MVC, lima jenis filter. Nest memiliki middleware dan empat jenis komponen di sekitar route handler, dan menjalankannya dalam urutan ini:

| Nest | Dijalankan | Padanan ASP.NET Core |
| --- | --- | --- |
| [Middleware](/middleware) | Sebelum routing, dengan request dan response mentah | Middleware yang didaftarkan dengan `app.Use()` |
| [Guard](/guards) | Setelah routing, untuk memutuskan apakah handler dijalankan | Authorization filter, `[Authorize]` |
| [Interceptor](/interceptors) | Di sekitar handler, dengan akses ke hasilnya | Action filter, result filter, endpoint filter |
| [Pipe](/pipes) | Pada setiap argumen, sebelum handler | Model binding dan validasi |
| [Exception filter](/exception-filters) | Ketika salah satu di atas melempar error | Exception filter, `IExceptionHandler` |

Seperti filter, guard, interceptor, pipe, dan exception filter diikat ke handler, controller, atau seluruh aplikasi, dengan `@UseGuards()`, `@UseInterceptors()`, `@UsePipes()`, dan `@UseFilters()`, atau sebagai provider `APP_GUARD`, `APP_INTERCEPTOR`, `APP_PIPE`, dan `APP_FILTER`. Lihat [Request lifecycle](/faq/request-lifecycle) untuk urutan lengkapnya.

Sebuah interceptor yang mencatat berapa lama waktu yang dibutuhkan setiap request, padanan dari `IAsyncActionFilter`:

```typescript
@@filename(common/timing.interceptor)
import { CallHandler, ExecutionContext, Injectable, Logger, NestInterceptor } from '@nestjs/common';
import { Observable, tap } from 'rxjs';

@Injectable()
export class TimingInterceptor implements NestInterceptor {
  private readonly logger = new Logger(TimingInterceptor.name);

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const started = performance.now();
    const handler = `${context.getClass().name}.${context.getHandler().name}`;
    return next
      .handle()
      .pipe(tap(() => this.logger.log(`${handler} took ${Math.round(performance.now() - started)} ms`)));
  }
}
```

`next.handle()` memainkan peran `await next()`. Method ini mengembalikan RxJS `Observable` dari hasil handler, yang dapat ditransformasikan oleh interceptor sebelum sampai ke klien. Lihat [Interceptor](/interceptors).

##### Exception filter dan problem details

Sebuah `IExceptionHandler` yang mengubah domain exception menjadi problem details:

```csharp
// OrderNotFoundHandler.cs
public class OrderNotFoundHandler : IExceptionHandler
{
    public async ValueTask<bool> TryHandleAsync(HttpContext context, Exception exception, CancellationToken ct)
    {
        if (exception is not OrderNotFoundException) return false;
        context.Response.StatusCode = StatusCodes.Status404NotFound;
        await context.Response.WriteAsJsonAsync(
            new ProblemDetails { Status = 404, Title = "Not Found", Detail = exception.Message }, ct);
        return true;
    }
}
```

Di Nest, ini adalah **exception filter**. `@Catch()` menyebutkan class exception yang ditanganinya, sehingga tidak perlu menulis pemeriksaan tipe:

```typescript
@@filename(common/order-not-found.filter)
import { Catch, type ArgumentsHost, type ExceptionFilter } from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import { OrderNotFoundError } from '../orders/order-not-found.error.js';

@Catch(OrderNotFoundError)
export class OrderNotFoundFilter implements ExceptionFilter {
  constructor(private readonly httpAdapterHost: HttpAdapterHost) {}

  catch(exception: OrderNotFoundError, host: ArgumentsHost) {
    const { httpAdapter } = this.httpAdapterHost;
    const response = host.switchToHttp().getResponse();
    httpAdapter.setHeader(response, 'Content-Type', 'application/problem+json');
    httpAdapter.reply(
      response,
      { type: 'about:blank', title: 'Not Found', status: 404, detail: exception.message },
      404,
    );
  }
}
```

Daftarkan untuk seluruh aplikasi sebagai provider `APP_FILTER` di root module, yang memungkinkannya menginjeksi provider lain:

```typescript
@@filename(app.module)
providers: [{ provide: APP_FILTER, useClass: OrderNotFoundFilter }],
```

`HttpException` dan subclass-nya, seperti `NotFoundException` dan `ConflictException`, adalah exception yang diubah Nest menjadi response secara otomatis, beserta statusnya. Exception lainnya menjadi `500`. Lihat [Exception filter](/exception-filters).

#### Autentikasi dan otorisasi

Dengan `@nestjs/authentication`, setiap route memerlukan pengguna yang sudah masuk sejak saat module didaftarkan, seperti fallback policy yang memerlukan pengguna terautentikasi. Credential provider, padanan dari authentication handler, membaca session cookie, bearer token, atau API key lalu memuat pengguna. `@Public()` membuka sebuah route, seperti `[AllowAnonymous]`, dan `@CurrentUser()` menginjeksi pengguna, di tempat controller biasanya membaca `User`:

```csharp
// MeController.cs
[ApiController]
[Authorize]
[Route("me")]
public class MeController : ControllerBase
{
    [HttpGet]
    public IActionResult Me() => Ok(new { Id = User.FindFirstValue(ClaimTypes.NameIdentifier) });
}
```

```typescript
@@filename(users/me.controller)
import { Controller, Get } from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import type { User } from './user.js';

@Controller('me')
export class MeController {
  @Get()
  me(@CurrentUser() user: User) {
    return user;
  }
}
```

Pengguna tersebut adalah objek Anda sendiri, dimuat oleh kode Anda, bukan `ClaimsPrincipal`. Package ini juga mencakup sebagian besar fungsi ASP.NET Core Identity dan endpoint-nya: pendaftaran dan proses masuk dengan password yang di-hash, sesi sisi server, verifikasi email dan tautan reset password, autentikasi dua faktor TOTP, login OpenID Connect, access token dan refresh token, serta API key. Status tersebut disimpan di database Anda melalui store yang Anda tulis sesuai interface yang didokumentasikan, bukan melalui schema Entity Framework. Lihat [Autentikasi](/security/authentication).

`@nestjs/authorization` menggantikan authorization policy dan requirement handler dengan **policy**: class yang method-nya memutuskan apakah pengguna boleh melakukan sesuatu, dengan pemeriksaan tipe terhadap route yang menggunakannya. Guard-nya menolak secara default, sehingga route yang tidak mendeklarasikan pemeriksaan akan tertutup:

```csharp
// ProductsController.cs
[HttpPost]
[Authorize(Policy = "Staff")]
public Task<Product> Create(CreateProductRequest request) => _productsService.CreateAsync(request);
```

```typescript
@@filename(products/product.policy)
import { Policy } from '@nestjs/authorization';
import type { User } from '../users/user.js';

@Policy()
export class ProductPolicy {
  create(user: User | null) {
    return !!user?.roles.includes('staff');
  }
}
```

```typescript
@@filename(products/products.controller)
@Post()
@Can(ProductPolicy, 'create')
create(@Body() dto: CreateProductDto) {
  return this.productsService.create(dto);
}
```

Otorisasi berbasis sumber daya, yang dilakukan ASP.NET Core dengan `IAuthorizationService.AuthorizeAsync(User, resource, policy)`, bekerja dengan cara yang sama: injeksikan `AuthorizationService` dan panggil `authorize()` dengan policy, ability, pengguna, dan datanya. Lihat [Otorisasi](/security/authorization).

#### Konfigurasi dan opsi

ASP.NET Core membaca `appsettings.json`, berkas per lingkungan seperti `appsettings.Production.json`, dan environment variable. `@nestjs/config` membaca berkas `.env` dan environment variable, dengan environment variable menang atas berkas, serta memvalidasinya saat startup, seperti `ValidateOnStart()`:

```json
{
  "Orders": {
    "PageSize": 20,
    "PaymentsUrl": "https://payments.example.com"
  }
}
```

```typescript
@@filename(app.module)
import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { z } from 'zod';
import ordersConfig from './orders/orders.config.js';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: [`.env.${process.env.NODE_ENV ?? 'development'}`, '.env'],
      validationSchema: z.object({
        ORDERS_PAGE_SIZE: z.coerce.number().int().positive().default(20),
        PAYMENTS_URL: z.url(),
      }),
      load: [ordersConfig],
    }),
  ],
})
export class AppModule {}
```

Dengan beberapa berkas dalam `envFilePath`, berkas pertama yang mendefinisikan variabel akan menang, sehingga `.env.production` menimpa `.env`, sebagaimana `appsettings.Production.json` menimpa `appsettings.json`. `NODE_ENV` memainkan peran `ASPNETCORE_ENVIRONMENT`. Jauhkan rahasia (secrets) dari berkas yang di-commit, seperti yang Anda lakukan dengan user secrets.

`IConfiguration["Orders:PageSize"]` menjadi `ConfigService.get()`, atau `getOrThrow()` untuk nilai yang wajib ada. Untuk grup pengaturan bertipe, padanan dari `IOptions<OrdersOptions>`, `registerAs()` mendeklarasikan sebuah namespace, dan `ConfigType` menentukan tipenya saat diinjeksi:

```typescript
@@filename(orders/orders.config)
import { registerAs } from '@nestjs/config';

export default registerAs('orders', () => ({
  pageSize: Number(process.env.ORDERS_PAGE_SIZE ?? 20),
  paymentsUrl: process.env.PAYMENTS_URL!,
}));
```

```typescript
@@filename(orders/orders.service)
import { Inject, Injectable } from '@nestjs/common';
import type { ConfigType } from '@nestjs/config';
import ordersConfig from './orders.config.js';

@Injectable()
export class OrdersService {
  constructor(
    @Inject(ordersConfig.KEY)
    private readonly config: ConfigType<typeof ordersConfig>,
  ) {}
}
```

Lihat [Konfigurasi](/application/configuration).

#### Akses data

Entity di Entity Framework Core paling langsung dipetakan ke TypeORM, melalui `@nestjs/typeorm`. Sebuah entity adalah class yang diberi decorator, dan module mendaftarkan sebuah repository untuknya:

```csharp
// Order.cs
public class Order
{
    public Guid Id { get; set; }
    public required string CustomerId { get; set; }
    public OrderStatus Status { get; set; }
}
```

```typescript
@@filename(orders/order.entity)
import { Column, Entity, PrimaryGeneratedColumn } from 'typeorm';

@Entity('orders')
export class Order {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column()
  customerId: string;

  @Column({ type: 'varchar', default: 'pending' })
  status: 'pending' | 'paid' | 'shipped';
}
```

```typescript
@@filename(orders/orders.module)
@Module({
  imports: [TypeOrmModule.forFeature([Order])],
  providers: [OrdersService],
  controllers: [OrdersController],
})
export class OrdersModule {}
```

```typescript
@@filename(orders/orders.service)
import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Order } from './order.entity.js';

@Injectable()
export class OrdersService {
  constructor(@InjectRepository(Order) private readonly orders: Repository<Order>) {}

  findPending(customerId: string) {
    return this.orders.findBy({ customerId, status: 'pending' });
  }
}
```

Tidak ada `DbContext` dan tidak ada LINQ. Satu repository per entity menggantikan `DbSet<T>`, query menerima objek kondisi atau melalui query builder, dan tidak ada `SaveChanges()` yang menyimpan perubahan terlacak: `save()`, `insert()`, dan `update()` menulis langsung saat Anda memanggilnya. `@InjectRepository(Order)` menyebutkan nama entity karena argumen tipe generik tidak ada saat runtime, sehingga Nest tidak dapat membedakan `Repository<Order>` dari `Repository<Customer>` hanya dari tipenya.

Sebuah transaksi menjalankan query-nya di dalam callback, dan melakukan commit saat callback selesai (resolve) serta rollback saat melempar error, sebagaimana blok `using var transaction = ...` dengan `CommitAsync()`:

```typescript
@@filename(orders/orders.service)
// constructor(private readonly dataSource: DataSource) {}, from 'typeorm'
async place(dto: CreateOrderDto) {
  return this.dataSource.transaction(async (manager) => {
    const order = await manager.save(Order, { customerId: dto.customerId });
    await manager.insert(OrderItem, dto.items.map((item) => ({ ...item, orderId: order.id })));
    return order;
  });
}
```

Jika Anda lebih suka menulis SQL bertipe dengan tipe hasil yang disimpulkan otomatis, [Drizzle](/data/drizzle) adalah opsi first-party lainnya. [Prisma](/data/prisma), [MikroORM](/data/mikroorm), yang unit of work dan identity map-nya paling dekat dengan change tracking milik EF Core, serta [Mongoose](/data/mongodb) juga dapat digunakan. `dotnet ef migrations` menjadi alat migrasi milik ORM tersebut. Lihat [Data](/data/overview).

#### Pekerjaan latar belakang

Sebuah `BackgroundService` berjalan bersamaan dengan web server. Nest mencakup penggunaannya dengan tiga alat:

- **Pekerjaan saat startup dan shutdown.** Sebuah provider mengimplementasikan `onApplicationBootstrap()` dan `onApplicationShutdown()`, padanan dari `StartAsync()` dan `StopAsync()`. Nest menjalankan shutdown hook pada `SIGTERM` hanya setelah Anda memanggil `app.enableShutdownHooks()` di `main.ts`, sementara host .NET menghentikan hosted service secara default. Lihat [Event lifecycle](/fundamentals/lifecycle-events).
- **Pekerjaan berdasarkan timer.** `@Cron()`, `@Interval()`, dan `@Timeout()` dari `@nestjs/schedule` menggantikan loop dengan `PeriodicTimer`, serta recurring job dari Hangfire atau Quartz.NET.
- **Pekerjaan yang diserahkan oleh request.** `@nestjs/bullmq` menempatkan job pada antrean yang dikonsumsi oleh worker, lengkap dengan retry dan penundaan, seperti background job di Hangfire.

```csharp
// InvoiceExportService.cs
public class InvoiceExportService : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        using var timer = new PeriodicTimer(TimeSpan.FromHours(1));
        while (await timer.WaitForNextTickAsync(stoppingToken))
        {
            // ...
        }
    }
}
```

```typescript
@@filename(invoices/invoice.jobs)
import { Injectable } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';

@Injectable()
export class InvoiceJobs {
  @Cron(CronExpression.EVERY_HOUR)
  async exportInvoices() {
    // ...
  }
}
```

Job terjadwal berjalan di setiap instance aplikasi. Untuk menjalankannya di satu instance saja, tambahkan `@OnOneInstance()` dari `@nestjs/locks`. Lihat [Penjadwalan tugas](/application/task-scheduling), [Antrean](/application/queues), dan [Distributed lock](/reliability/locks).

Event dalam proses (in-process), peran yang sering dimainkan notifikasi MediatR, berasal dari `@nestjs/event-emitter`, dengan `EventEmitter2.emit()` dan `@OnEvent()`. Untuk command dan query bergaya MediatR, lihat [CQRS](/recipes/cqrs).

#### Memanggil layanan lain

`IHttpClientFactory` dan typed client menjadi `HttpClient` dari `@nestjs/http-client`, dibangun di atas `fetch` milik Node, dengan base URL, timeout, retry, dan named client yang didaftarkan per module. Timeout, retry, circuit breaker, dan bulkhead dari Polly menjadi decorator dari `@nestjs/resilience`. Lihat [HTTP client](/application/http-client) dan [Resilience](/reliability/resilience).

#### Health check dan observabilitas

`AddHealthChecks()` dan `MapHealthChecks()` menjadi controller yang menggunakan `@nestjs/terminus`, dengan indikator untuk database, dependensi HTTP, disk, dan memori:

```typescript
@@filename(health/health.controller)
import { Controller, Get } from '@nestjs/common';
import { Public } from '@nestjs/authentication';
import { HealthCheck, HealthCheckService, TypeOrmHealthIndicator } from '@nestjs/terminus';

@Public()
@Controller('health')
export class HealthController {
  constructor(
    private readonly health: HealthCheckService,
    private readonly db: TypeOrmHealthIndicator,
  ) {}

  @Get('live')
  @HealthCheck()
  live() {
    return this.health.check([]);
  }

  @Get('ready')
  @HealthCheck()
  ready() {
    return this.health.check([() => this.db.pingCheck('database')]);
  }
}
```

`@Public()` hanya diperlukan dengan `@nestjs/authentication`, yang menutup setiap route secara default. Lihat [Health check](/reliability/terminus).

`ILogger<OrdersService>` menjadi `new Logger(OrdersService.name)`, dan `ConsoleLogger` dengan opsi `json` menulis log JSON terstruktur. Lihat [Logger](/application/logger). Untuk trace, error, dan metrik dari aplikasi yang sedang berjalan—peran yang dimainkan Application Insights pada banyak aplikasi ASP.NET Core—lihat [NestJS Observe](/observability/overview).

#### OpenAPI

Swashbuckle, NSwag, dan `Microsoft.AspNetCore.OpenApi` menjadi `@nestjs/swagger`, yang membangun dokumen dari controller dan DTO serta menyajikan Swagger UI:

```typescript
@@filename(main)
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';

const config = new DocumentBuilder().setTitle('Orders API').setVersion('1.0').build();
SwaggerModule.setup('api', app, () => SwaggerModule.createDocument(app, config));
```

Swagger UI kemudian tersedia di `/api`. [Plugin CLI](/openapi/cli-plugin) membaca tipe property dan opsionalitas dari kode sumber TypeScript saat build, seperti compiler C# memberikan tipe ke Swashbuckle melalui reflection, sehingga DTO tidak memerlukan `@ApiProperty()` di setiap field. Zod dan schema Standard Schema lainnya juga dapat mendeskripsikan dokumen. Lihat [OpenAPI](/openapi/introduction).

#### Pengujian

`WebApplicationFactory<Program>` menjadi testing module, dan `HttpClient` yang dibuatnya menjadi [Supertest](https://github.com/ladjs/supertest). Testing module yang mengimpor `AppModule` menjalankan seluruh aplikasi, dan `overrideProvider()` mengganti provider di dalamnya, seperti yang dilakukan `ConfigureTestServices()`:

```csharp
// OrdersTests.cs
public class OrdersTests(WebApplicationFactory<Program> factory) : IClassFixture<WebApplicationFactory<Program>>
{
    [Fact]
    public async Task ReturnsAnOrder()
    {
        var client = factory.WithWebHostBuilder(builder => builder.ConfigureTestServices(services =>
            services.AddSingleton<IOrdersService>(new FakeOrdersService()))).CreateClient();

        var order = await client.GetFromJsonAsync<Order>("/orders/42");
        Assert.Equal("42", order!.Id);
    }
}
```

```typescript
const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
  .overrideProvider(OrdersService)
  .useValue(new FakeOrdersService())
  .compile();
```

Testing module juga dapat memuat hanya bagian yang dibutuhkan oleh pengujian. Pengujian di bawah ini hanya membuat controller, dengan service palsu sebagai pengganti service yang asli, sehingga tidak memerlukan database:

```typescript
@@filename(src/orders/orders.controller.spec)
import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { vi } from 'vitest';
import { OrdersController } from './orders.controller.js';
import { OrdersService } from './orders.service.js';

describe('OrdersController', () => {
  let app: INestApplication;
  const ordersService = { findOne: vi.fn() };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [OrdersController],
      providers: [{ provide: OrdersService, useValue: ordersService }],
    }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
  });

  afterAll(() => app.close());

  it('returns an order', async () => {
    ordersService.findOne.mockResolvedValue({ id: '42', customerId: 'c-1', status: 'pending' });
    const response = await request(app.getHttpServer()).get('/orders/42').expect(200);
    expect(response.body.id).toBe('42');
  });
});
```

Proyek baru menggunakan [Vitest](https://vitest.dev/) sebagai test runner, menggantikan xUnit dan Moq. Pengujian unit juga dapat membuat class yang diuji menggunakan `new` dan meneruskan objek palsu ke constructor-nya, karena provider adalah class biasa. Lihat [Pengujian](/fundamentals/testing).

#### Apa yang berbeda

Pemetaan di atas berlaku untuk struktur. Berikut adalah perbedaan yang mengubah cara Anda menulis kode.

**Satu thread, sebuah event loop, tanpa thread pool.** `async` dan `await` terlihat sama di TypeScript dan C#, dan I/O bekerja dengan cara yang sama: sementara sebuah request menunggu database, request lain tetap berjalan. Perbedaannya adalah apa yang menjalankan kode Anda. ASP.NET Core menjadwalkan continuation pada thread pool, sehingga pekerjaan yang terikat CPU dalam satu request mengambil satu thread. Node.js menjalankan seluruh JavaScript Anda pada satu thread, sehingga pekerjaan berat CPU di dalam handler, seperti melakukan hashing pada file besar atau loop sinkron yang panjang, akan menghambat setiap request lain dalam proses tersebut. Tidak ada `Task.Run()` untuk memindahkannya ke tempat lain: pindahkan ke [queue](/application/queues) atau worker thread, dan jalankan beberapa proses atau container untuk memanfaatkan beberapa core. Tidak ada pula `SynchronizationContext` dan `ConfigureAwait(false)` yang perlu Anda pikirkan.

**Tidak ada `CancellationToken` secara default.** ASP.NET Core mengikat `HttpContext.RequestAborted` ke parameter `CancellationToken`. Handler Nest tidak menerima sinyal pembatalan kecuali memintanya. Padanan di JavaScript adalah `AbortSignal`: `@Signal()` dari [`@nestjs/resilience`](/reliability/resilience) menyuntikkan sinyal yang dibatalkan saat batas waktu route habis, `@SseSignal()` menyuntikkan sinyal untuk stream [Server-Sent Events](/http/server-sent-events), dan [HTTP client](/application/http-client) serta `fetch()` menerimanya.

**Dependency injection berjalan berdasarkan metadata decorator.** Compiler TypeScript mencatat tipe parameter constructor dari class yang diberi decorator (`emitDecoratorMetadata`), dan Nest membacanya saat aplikasi dimulai. Interface dan argumen tipe generik tidak bertahan setelah kompilasi, itulah sebabnya injeksi menggunakan class, abstract class, atau token, dan mengapa repository diinjeksikan dengan `@InjectRepository(Order)` alih-alih menggunakan tipe generiknya.

**Tipe adalah pemeriksaan saat compile-time.** System.Text.Json membuat tipe yang dideklarasikan oleh sebuah action, dan model binding memvalidasinya. Di Nest, body request berupa JSON biasa, dan hanya [validation pipe](/application/validation) yang memeriksa serta mengonversinya. Hal yang sama berlaku untuk apa pun yang melintasi batas proses: baris database, pesan queue, dan response dari service lain.

**Decorator adalah fungsi.** Atribut C# adalah metadata pasif yang dibaca framework melalui reflection. Decorator TypeScript adalah fungsi yang berjalan saat class didefinisikan, dan decorator Nest menggunakannya untuk mencatat metadata yang akan dibaca kemudian. Nest menggunakan `experimentalDecorators` milik TypeScript, yang diaktifkan secara otomatis pada proyek yang di-generate.

**Angka berupa double.** Tipe `number` di JavaScript adalah float 64-bit, dan tidak ada tipe `decimal`. Simpan nilai uang dalam satuan sen berupa integer, atau gunakan library decimal dan tipe `numeric` di database Anda, yang oleh sebagian besar driver dikembalikan sebagai string.

**ES modules dan npm.** Package Nest 12 adalah ES modules, dan proyek yang di-generate sebagai ESM mengimpor file lokal dengan ekstensi `.js`, bahkan dari file `.ts`, karena itulah nama file hasil kompilasinya. npm dan `package.json` menggantikan NuGet dan `.csproj`, `tsc` atau [SWC](/recipes/swc) menggantikan compiler C#, dan output build berupa JavaScript biasa yang berjalan di Node.js. Lihat [Package ESM](/migration-guide#esm-packages).
