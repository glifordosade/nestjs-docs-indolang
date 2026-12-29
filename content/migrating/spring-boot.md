### Beralih dari Spring Boot

Nest dibangun di atas gagasan yang sudah akrab bagi pengembang Spring Boot: container dependency injection, injeksi constructor, controller dan service, class konfigurasi, serta decorator yang terbaca seperti anotasi. Konfigurasi, validasi, keamanan, penjadwalan, pemeriksaan kesehatan, dan OpenAPI berasal dari package pihak pertama. Yang berubah adalah bahasanya, TypeScript, dan runtime-nya, Node.js.

Halaman ini memetakan konsep Spring Boot ke padanannya di Nest, dengan potongan kode singkat berdampingan. Halaman ini diakhiri dengan [apa yang berbeda](/migrating/spring-boot#apa-yang-berbeda), yang lebih penting daripada sintaksisnya.

#### Sekilas pandang

| Spring Boot | Nest | Baca selengkapnya |
| --- | --- | --- |
| `@SpringBootApplication`, `SpringApplication.run()` | Root module dan `NestFactory.create()` | [Langkah pertama](/first-steps) |
| `@Component`, `@Service`, `@Repository` | Class `@Injectable()`, dicantumkan di `providers` pada sebuah module | [Provider](/providers) |
| `@Configuration` dan `@Bean` | Module dan factory provider (`useFactory`) | [Custom provider](/fundamentals/custom-providers) |
| Auto-configuration dan starter | Dynamic module, seperti `ConfigModule.forRoot()` | [Dynamic module](/fundamentals/dynamic-modules) |
| Cakupan bean: singleton, prototype, request | Injection scope: `DEFAULT`, `TRANSIENT`, `REQUEST` | [Injection scope](/fundamentals/injection-scopes) |
| `@PostConstruct`, `@PreDestroy`, `ApplicationRunner` | `onModuleInit()`, `onApplicationShutdown()`, `onApplicationBootstrap()` | [Event lifecycle](/fundamentals/lifecycle-events) |
| `@RestController`, `@GetMapping`, `@PathVariable` | `@Controller()`, `@Get()`, `@Param()` | [Controller](/controllers) |
| Bean Validation (`@Valid`, `@NotBlank`) | Pipe, dengan DTO class-validator atau Standard Schema seperti Zod | [Validasi](/application/validation) |
| `@ControllerAdvice`, `@ExceptionHandler` | Exception filter | [Exception filter](/exception-filters) |
| Servlet filter | Middleware | [Middleware](/middleware) |
| `HandlerInterceptor`, `@Around` advice | Interceptor dan guard | [Interceptor](/interceptors), [Guard](/guards) |
| Spring Security | `@nestjs/authentication` dan `@nestjs/authorization` | [Autentikasi](/security/authentication), [Otorisasi](/security/authorization) |
| `application.yml`, `@Value`, `@ConfigurationProperties`, profil | `@nestjs/config` | [Konfigurasi](/application/configuration) |
| Spring Data JPA | `@nestjs/typeorm`, `@nestjs/drizzle`, dan ORM lainnya | [Data](/data/overview) |
| `@Scheduled` | `@nestjs/schedule` | [Penjadwalan tugas](/application/task-scheduling) |
| ShedLock | `@nestjs/locks` | [Distributed lock](/reliability/locks) |
| `ApplicationEventPublisher`, `@EventListener` | `@nestjs/event-emitter` | [Event](/application/events) |
| `RestClient`, `WebClient` | `@nestjs/http-client` | [HTTP client](/application/http-client) |
| Resilience4j | `@nestjs/resilience` | [Ketahanan](/reliability/resilience) |
| Endpoint kesehatan Actuator | `@nestjs/terminus` | [Pemeriksaan kesehatan](/reliability/terminus) |
| springdoc-openapi | `@nestjs/swagger` | [OpenAPI](/openapi/introduction) |
| SLF4J dan Logback | `Logger` dari `@nestjs/common` | [Logger](/application/logger) |
| `@SpringBootTest`, `@WebMvcTest`, MockMvc, `@MockitoBean` | `@nestjs/testing` dan Supertest | [Pengujian](/fundamentals/testing) |
| Spring WebSocket | Gateway | [Gateway](/websockets/gateways) |
| Spring for Apache Kafka, Spring AMQP | `@nestjs/microservices` | [Microservice](/microservices/basics) |

#### Memulai proyek

Spring Initializr menghasilkan proyek dengan class utama. Nest CLI melakukan hal yang sama:

```bash
$ npm i -g @nestjs/cli
$ nest new orders-api
```

Titik masuk aplikasi Spring Boot:

```java
// OrdersApplication.java
@SpringBootApplication
public class OrdersApplication {
  public static void main(String[] args) {
    SpringApplication.run(OrdersApplication.class, args);
  }
}
```

Titik masuk aplikasi Nest:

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

`npm run start:dev` menjalankan aplikasi dan memulainya ulang saat ada berkas yang berubah, seperti Spring Boot DevTools. `nest generate` (atau `nest g`) menambahkan module, controller, atau service beserta berkas pengujiannya, dan `nest g resource orders` menghasilkan seluruh potongan CRUD. Lihat [Penggunaan CLI](/cli/usages).

#### Bean menjadi provider

Sebuah bean Spring adalah class yang dibuat dan diinjeksi oleh container. Di Nest, ini adalah **provider**: sebuah class yang diberi decorator `@Injectable()`. Dependency injection melalui constructor bekerja dengan cara yang sama, dan tidak memerlukan `@Autowired`:

```java
// OrdersService.java
@Service
public class OrdersService {
  private final OrdersRepository ordersRepository;

  public OrdersService(OrdersRepository ordersRepository) {
    this.ordersRepository = ordersRepository;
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

`private readonly` di constructor mendeklarasikan sekaligus menetapkan field dalam satu langkah, sehingga isi class tetap kosong.

Tidak ada pemindaian komponen. Spring mencari class `@Service` di classpath; Nest hanya membuat provider yang tercantum dalam suatu module. Setiap provider dimiliki oleh sebuah **module**:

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

Module juga merupakan batasan yang tidak dimiliki oleh application context Spring. Sebuah provider hanya terlihat di dalam module-nya sendiri, kecuali module tersebut mencantumkannya di `exports` dan module lain menambahkan module tersebut ke `imports`-nya. `@Import` di Spring menggabungkan konfigurasi ke dalam satu context; `imports` di Nest membuat provider yang diekspor oleh module lain tersedia, dan tidak ada yang lain. Lihat [Module](/modules).

Ketika suatu dependensi tidak dapat diselesaikan, aplikasi gagal saat startup dengan error yang menyebutkan nama class, dependensi yang hilang, dan module-nya, hampir sama seperti Spring gagal saat terdapat dependensi yang tidak terpenuhi.

##### Interface dan qualifier

Di Spring, sebuah constructor dapat meminta sebuah interface, dan container menemukan bean yang mengimplementasikannya. Interface TypeScript dihapus selama kompilasi, sehingga Nest tidak dapat melihatnya saat runtime. Gunakan **abstract class** sebagai kontrak sebagai gantinya. Abstract class tetap ada saat runtime, sehingga berfungsi sebagai token injeksi:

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

Class yang membutuhkannya mendeklarasikan `private readonly paymentGateway: PaymentGateway` di constructor-nya, seperti provider lainnya. Di mana Spring menggunakan `@Qualifier` untuk memilih salah satu dari beberapa bean dengan tipe yang sama, Nest menggunakan token string atau `Symbol` dan decorator `@Inject()`. Lihat [Interface dan abstract class](/fundamentals/custom-providers#interfaces-and-abstract-classes).

#### `@Configuration` dan `@Bean` menjadi factory provider

Sebuah method `@Bean` membangun objek yang bukan class milik Anda, atau yang memerlukan penyiapan:

```java
// StorageConfig.java
@Configuration
public class StorageConfig {
  @Bean
  public S3Client s3Client(StorageProperties properties) {
    return S3Client.builder().region(Region.of(properties.region())).build();
  }
}
```

Di Nest, ini adalah **factory provider**. `inject` mencantumkan provider yang diteruskan ke factory secara berurutan:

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

Factory tersebut bisa berupa `async`, dan Nest menunggunya sebelum membuat provider yang bergantung padanya. Lihat [Factory provider](/fundamentals/custom-providers#factory-providers-usefactory) dan [Asynchronous provider](/fundamentals/async-providers).

Spring Boot starter mengonfigurasi dirinya sendiri dari classpath dan properties. Package Nest menyediakan **dynamic module** yang Anda impor dan konfigurasi secara eksplisit: `ConfigModule.forRoot()`, `TypeOrmModule.forRootAsync()`, `ScheduleModule.forRoot()`. Tidak ada yang terkonfigurasi hanya dengan diinstal.

#### Scope dan lifecycle

| Spring | Nest |
| --- | --- |
| Singleton (default) | `Scope.DEFAULT` (default) |
| `@Scope("prototype")` | `Scope.TRANSIENT`: instance baru untuk setiap class yang menginjeksikannya |
| `@RequestScope` | `Scope.REQUEST` |
| `@PostConstruct` | `onModuleInit()` |
| `ApplicationRunner`, `ApplicationReadyEvent` | `onApplicationBootstrap()` |
| `@PreDestroy` | `onModuleDestroy()`, `onApplicationShutdown()` |

Bean dengan request scope di Spring diinjeksi ke singleton melalui proxy. Nest tidak memiliki proxy: provider yang menginjeksi provider dengan request scope juga menjadi request-scoped, hingga ke controller, dan setiap request membuat ulang seluruh rantainya. Pertahankan provider sebagai singleton. Ketika provider membutuhkan sesuatu dari request saat ini, seperti user atau tenant, bacalah dari penyimpanan `AsyncLocalStorage`, yang berperan seperti `ThreadLocal`. Lihat [Async local storage](/recipes/async-local-storage).

Spring Boot mendaftarkan shutdown hook JVM, sehingga method `@PreDestroy` dijalankan pada `SIGTERM` tanpa penyiapan apa pun. Nest menjalankan `onModuleDestroy()` dan `onApplicationShutdown()` pada sinyal hanya setelah Anda memanggil `app.enableShutdownHooks()` di `main.ts`. Lihat [Penutupan aplikasi](/fundamentals/lifecycle-events#penutupan-aplikasi).

#### Controller

Sebuah controller Spring:

```java
// OrdersController.java
@RestController
@RequestMapping("/orders")
public class OrdersController {
  private final OrdersService ordersService;

  public OrdersController(OrdersService ordersService) {
    this.ordersService = ordersService;
  }

  @GetMapping
  public List<Order> findAll(@RequestParam(defaultValue = "0") int page) {
    return ordersService.findAll(page);
  }

  @GetMapping("/{id}")
  public Order findOne(@PathVariable String id) {
    return ordersService.findOne(id);
  }

  @PostMapping
  @ResponseStatus(HttpStatus.CREATED)
  public Order create(@Valid @RequestBody CreateOrderRequest request) {
    return ordersService.create(request);
  }

  @DeleteMapping("/{id}")
  @ResponseStatus(HttpStatus.NO_CONTENT)
  public void remove(@PathVariable String id) {
    ordersService.remove(id);
  }
}
```

Controller yang sama di Nest:

```typescript
@@filename(orders/orders.controller)
import { Body, Controller, Delete, Get, HttpCode, Param, ParseIntPipe, Post, Query } from '@nestjs/common';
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
  findOne(@Param('id') id: string) {
    return this.ordersService.findOne(id);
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

- Parameter route ditulis `:id`, di mana Spring membungkus namanya dengan kurung kurawal.
- Handler `POST` menjawab dengan `201 Created` secara default, dan setiap method lainnya `200 OK`. `@HttpCode()` mengubahnya.
- Handler bisa berupa `async` dan mengembalikan `Promise`. Nest menunggunya dan melakukan serialisasi hasilnya sebagai JSON, seperti yang dilakukan Spring dengan Jackson.
- Parameter query dan route diterima sebagai string. `ParseIntPipe` mengonversi dan memvalidasinya, seperti konversi tipe pada Spring.
- Tidak ada `ResponseEntity`. Kembalikan body-nya, atur header dengan `@Header()`, dan lempar exception untuk status error, seperti `throw new NotFoundException()`. Lihat [Exception HTTP bawaan](/exception-filters#exception-http-bawaan).

Controller dicantumkan dalam `controllers` di module-nya, bukan ditemukan secara otomatis.

#### Validasi

Spring memvalidasi body request `@Valid` dengan anotasi Bean Validation:

```java
// CreateOrderRequest.java
public record CreateOrderRequest(
  @NotBlank String customerId,
  @NotEmpty List<@Valid OrderItem> items,
  @Size(max = 500) String note
) {}
```

Nest memvalidasi dengan **pipe**. Padanan terdekatnya adalah `ValidationPipe` dengan class DTO yang property-nya memiliki decorator [class-validator](https://github.com/typestack/class-validator):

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

Ikat pipe tersebut sekali untuk seluruh aplikasi, setara dengan `@Valid` pada setiap body:

```typescript
@@filename(main)
app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
```

`whitelist` menghapus property yang tidak dideklarasikan oleh DTO, dan `transform` mengubah body menjadi instance dari class DTO. Body yang tidak valid akan menerima `400 Bad Request` yang mencantumkan setiap aturan yang gagal.

Sebagai alternatif, deskripsikan body dengan library [Standard Schema](https://standardschema.dev/) seperti Zod, dan tipe parameter akan disimpulkan dari schema. Ikat `StandardSchemaValidationPipe` secara global, dan teruskan schema dengan opsi `schema` dari `@Body()`:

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

> warning **Peringatan** Tipe TypeScript tidak ada saat runtime, jadi anotasi tipe saja tidak memvalidasi apa pun. Tanpa validation pipe, `@Body() dto: CreateOrderDto` akan menerima JSON apa pun yang dikirim oleh klien. Ikat salah satu pipe tersebut secara global, seperti di atas.

Lihat [Validasi](/application/validation) untuk kedua pipe tersebut.

#### Penanganan exception

`@RestControllerAdvice` memetakan exception ke response:

```java
// ApiExceptionHandler.java
@RestControllerAdvice
public class ApiExceptionHandler {
  @ExceptionHandler(OrderNotFoundException.class)
  public ProblemDetail handle(OrderNotFoundException exception) {
    return ProblemDetail.forStatusAndDetail(HttpStatus.NOT_FOUND, exception.getMessage());
  }
}
```

Di Nest, ini adalah **exception filter**. `@Catch()` menyebutkan class exception yang ditanganinya:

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

`HttpException` dan subclass-nya, seperti `NotFoundException` dan `ConflictException`, berperan seperti `ResponseStatusException`: lempar di mana saja, dan filter bawaan akan mengubahnya menjadi response JSON beserta statusnya. Exception lainnya akan menjadi `500`. Lihat [Exception filter](/exception-filters).

#### Filter, interceptor, dan aspect

Spring memiliki servlet filter, `HandlerInterceptor`, dan AOP advice. Nest memiliki empat jenis komponen di sekitar route handler, dan menjalankannya dalam urutan berikut:

| Nest | Dijalankan | Padanan Spring |
| --- | --- | --- |
| [Middleware](/middleware) | Sebelum routing, dengan request dan response mentah | Servlet `Filter`, `OncePerRequestFilter` |
| [Guard](/guards) | Setelah routing, untuk menentukan apakah handler dijalankan | Bagian otorisasi dari security filter chain, `HandlerInterceptor.preHandle()` yang mengembalikan `false` |
| [Interceptor](/interceptors) | Di sekitar handler, dengan akses ke hasilnya | `HandlerInterceptor`, advice `@Around` pada controller |
| [Pipe](/pipes) | Pada setiap argumen, sebelum handler | Konversi tipe dan validasi |
| [Exception filter](/exception-filters) | Ketika apa pun di atas melempar exception | `@ControllerAdvice` |

Sebuah interceptor yang mencatat berapa lama setiap request berlangsung:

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

Interceptor membungkus route handler (serta message dan event handler di microservice dan gateway), bukan method sembarangan. Tidak ada AOP serba guna: tidak ada `@Transactional`, `@Cacheable`, atau `@Retryable` pada method bean mana pun. Package Nest mencakup kasus tersebut pada route handler, seperti `CacheInterceptor` di [Caching](/data/caching) dan `@Retry()` di [Resilience](/reliability/resilience), serta dengan API eksplisit di dalam service, seperti objek kebijakan Resilience dan callback transaksi di [Akses data](/migrating/spring-boot#akses-data) di bawah ini.

#### Keamanan

Dengan `@nestjs/authentication`, setiap route memerlukan pengguna yang sudah masuk sejak module didaftarkan, seperti `anyRequest().authenticated()` di Spring Security. Credential provider, padanan dari `AuthenticationProvider`, membaca cookie sesi, bearer token, atau API key lalu memuat pengguna. `@Public()` membuka sebuah route, seperti `permitAll()`, dan `@CurrentUser()` menginjeksi pengguna, seperti `@AuthenticationPrincipal`:

```java
// MeController.java
@RestController
public class MeController {
  @GetMapping("/me")
  public User me(@AuthenticationPrincipal User user) {
    return user;
  }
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

Selain sesi sisi server, password hashing, dan masuk dengan OpenID Connect, package ini menyediakan alur yang biasanya ditulis sendiri oleh aplikasi Spring, seperti pendaftaran, tautan verifikasi email dan reset kata sandi, autentikasi dua faktor TOTP, rotating refresh token, dan API key yang dibuat serta dicabut oleh pengguna. Lihat [Autentikasi](/security/authentication).

Untuk keamanan method, `@nestjs/authorization` menggantikan ekspresi `@PreAuthorize` dengan **policy**: class yang method-nya memutuskan apakah seorang pengguna boleh melakukan sesuatu, dengan pengecekan tipe terhadap route yang menggunakannya. Seperti authentication guard, guard-nya menolak secara default, sehingga route yang tidak mendeklarasikan pemeriksaan akan tertutup:

```java
// ProductsController.java
@PostMapping
@PreAuthorize("hasRole('STAFF')")
public Product create(@Valid @RequestBody CreateProductRequest request) {
  return productsService.create(request);
}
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

Pemeriksaan yang bergantung pada sebuah rekaman data, seperti "pelanggan hanya melihat pesanan mereka sendiri", ditempatkan di service dengan `AuthorizationService.authorize()`, hampir sama seperti `@PostAuthorize`. Lihat [Otorisasi](/security/authorization).

#### Konfigurasi dan profil

Spring Boot membaca `application.yml`, file khusus profil, dan variabel lingkungan. `@nestjs/config` membaca file `.env` dan variabel lingkungan, dengan variabel lingkungan mengalahkan file tersebut, serta memvalidasinya saat startup:

```yaml
# application.yml
orders:
  page-size: 20
  payments-url: https://payments.example.com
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

Dengan beberapa file di dalam `envFilePath`, file pertama yang mendefinisikan sebuah variabel akan menang, sehingga `.env.production` menimpa `.env`, sebagaimana `application-prod.yml` menimpa `application.yml`. Nest tidak memiliki profil bawaan sendiri; `NODE_ENV` adalah pembeda yang umum digunakan.

`@Value` menjadi `ConfigService.get()`, atau `getOrThrow()` untuk nilai yang wajib ada. Untuk sekelompok pengaturan bertipe, padanan dari class `@ConfigurationProperties`, `registerAs()` mendeklarasikan sebuah namespace, dan `ConfigType` memberikan tipenya di tempat ia di-inject:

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

`@ConditionalOnProperty` memiliki padanan di `ConditionalModule.registerWhen()`, yang hanya mengimpor sebuah module ketika variabel lingkungan mengizinkannya. Lihat [Konfigurasi](/application/configuration).

#### Akses data

Entity dan repository Spring Data JPA paling langsung dipetakan ke TypeORM, melalui `@nestjs/typeorm`. Sebuah entity adalah class yang didekorasi, dan module mendaftarkan sebuah repository untuknya:

```java
// Order.java
@Entity
@Table(name = "orders")
public class Order {
  @Id @GeneratedValue(strategy = GenerationType.UUID)
  private String id;

  @Column(nullable = false)
  private String customerId;

  @Enumerated(EnumType.STRING)
  private OrderStatus status;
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

Tidak ada method query turunan (derived query methods): `findByCustomerIdAndStatus()` menjadi `findBy()` dengan objek kondisi, dan hal yang lebih kompleks dilakukan melalui query builder TypeORM. `@InjectRepository(Order)` menyebutkan entity karena argumen tipe generik tidak ada saat runtime, sehingga Nest tidak dapat membedakan `Repository<Order>` dari `Repository<Customer>` hanya berdasarkan tipenya.

Tidak ada `@Transactional` juga. Jalankan query transaksi di dalam callback, dan query tersebut akan di-commit ketika selesai (resolve) dan di-rollback ketika melempar error:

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

Jika Anda lebih suka menulis SQL bertipe daripada memetakan entity, [Drizzle](/data/drizzle) adalah opsi pihak pertama lainnya, lebih dekat dengan jOOQ daripada JPA. [Prisma](/data/prisma), [MikroORM](/data/mikroorm), yang unit of work-nya paling dekat dengan persistence context JPA, dan [Mongoose](/data/mongodb) juga dapat digunakan. Migrasi Flyway dan Liquibase menjadi alat migrasi bawaan ORM tersebut. Lihat [Data](/data/overview).

#### Penjadwalan, event, dan pekerjaan latar belakang

`@Scheduled` menjadi `@Cron()`, `@Interval()`, atau `@Timeout()` dari `@nestjs/schedule`. Keduanya menggunakan ekspresi cron enam kolom dengan detik di awal, meskipun di Nest kolom detik bersifat opsional:

```java
// InvoiceJobs.java
@Scheduled(cron = "0 0 2 * * *")
public void exportInvoices() { ... }
```

```typescript
@@filename(invoices/invoice.jobs)
import { Injectable } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';

@Injectable()
export class InvoiceJobs {
  @Cron('0 0 2 * * *')
  async exportInvoices() {
    // ...
  }
}
```

Pekerjaan terjadwal berjalan di setiap instance aplikasi, seperti halnya `@Scheduled`. Di mana aplikasi Spring menggunakan ShedLock, tambahkan `@OnOneInstance()` dari `@nestjs/locks`. Lihat [Penjadwalan tugas](/application/task-scheduling) dan [Distributed locks](/reliability/locks).

`ApplicationEventPublisher` dan `@EventListener` menjadi `EventEmitter2.emit()` dan `@OnEvent()` dari `@nestjs/event-emitter`. `@Async` tidak memiliki padanan, karena I/O di Node.js sudah bersifat asynchronous: method `async` yang menunggu (await) database atau panggilan HTTP tidak menahan thread saat menunggu. Pekerjaan yang harus sepenuhnya keluar dari request, seperti mengirim email atau membuat laporan, masuk ke antrean (queue) dengan `@nestjs/bullmq`. Lihat [Event](/application/events) dan [Antrean](/application/queues).

#### Memanggil layanan lain

`RestClient` dan `WebClient` menjadi `HttpClient` dari `@nestjs/http-client`, yang dibangun di atas `fetch` Node, dengan base URL, timeout, retry, dan named client. Timeout, retry, circuit breaker, dan bulkhead dari Resilience4j menjadi decorator dari `@nestjs/resilience`. Lihat [HTTP client](/application/http-client) dan [Resilience](/reliability/resilience).

#### Health check dan observabilitas

Endpoint health dari Actuator menjadi controller yang menggunakan `@nestjs/terminus`, dengan indikator untuk database, dependensi HTTP, disk, dan memori:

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

`@Public()` hanya diperlukan dengan `@nestjs/authentication`, yang menutup setiap route secara default. Lihat [Health check](/reliability/terminus). Untuk trace, error, dan metrik dari aplikasi yang sedang berjalan—peran yang dimainkan Micrometer dan agen APM di Spring—lihat [NestJS Observe](/observability/overview).

#### OpenAPI

springdoc-openapi menjadi `@nestjs/swagger`, yang membangun dokumen dari controller dan DTO serta menyajikan Swagger UI:

```typescript
@@filename(main)
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';

const config = new DocumentBuilder().setTitle('Orders API').setVersion('1.0').build();
SwaggerModule.setup('api', app, () => SwaggerModule.createDocument(app, config));
```

Swagger UI kemudian tersedia di `/api`. [Plugin CLI](/openapi/cli-plugin) membaca tipe property dan sifat opsional dari kode sumber TypeScript saat waktu build, sehingga DTO tidak memerlukan `@ApiProperty()` di setiap field. Zod dan schema Standard Schema lainnya juga dapat mendeskripsikan dokumen tersebut. Lihat [OpenAPI](/openapi/introduction).

#### Pengujian

Module pengujian dengan [Supertest](https://github.com/ladjs/supertest) menggantikan MockMvc. Seperti `@WebMvcTest`, pengujian di bawah ini hanya membuat controller, dengan service palsu sebagai pengganti service yang asli:

```java
// OrdersControllerTest.java
@WebMvcTest(OrdersController.class)
class OrdersControllerTest {
  @Autowired MockMvc mvc;
  @MockitoBean OrdersService ordersService;

  @Test
  void returnsAnOrder() throws Exception {
    when(ordersService.findOne("42")).thenReturn(new Order("42", "c-1", OrderStatus.PENDING));
    mvc.perform(get("/orders/42")).andExpect(status().isOk()).andExpect(jsonPath("$.id").value("42"));
  }
}
```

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

Untuk padanan `@SpringBootTest`, impor `AppModule` sebagai gantinya, dan ganti provider dengan `overrideProvider()`, seperti yang dilakukan `@MockitoBean`. Proyek baru menggunakan [Vitest](https://vitest.dev/) sebagai test runner, menggantikan JUnit dan Mockito. Pengujian unit juga dapat membuat class yang diuji dengan `new` dan meneruskan objek palsu ke constructor-nya, karena provider adalah class biasa. Lihat [Pengujian](/fundamentals/testing).

#### Apa yang berbeda

Pemetaan di atas berlaku untuk struktur. Berikut adalah perbedaan yang mengubah cara Anda menulis kode.

**Satu thread, satu event loop, tanpa thread pool.** Aplikasi Spring MVC memberikan satu thread untuk setiap request, dan thread yang terblokir hanya memblokir request-nya sendiri. Node.js menjalankan kode Anda di satu thread, dan ketika sebuah request menunggu database, request lainnya tetap berjalan. Hal itu membuat I/O menjadi murah: ribuan request bersamaan tidak memerlukan penyetelan thread pool, sangat mirip dengan WebFlux atau virtual thread. Namun pekerjaan yang berat secara CPU di dalam handler, seperti melakukan hashing file besar atau perulangan sinkron yang panjang, akan menghambat setiap request lain di dalam proses tersebut. Pindahkan ke [antrean](/application/queues) atau worker thread, dan jalankan beberapa proses atau container untuk memanfaatkan beberapa core. Driver database dan HTTP client bersifat asynchronous, sehingga kode I/O di-`await` alih-alih memblokir.

**Tidak ada `ThreadLocal`.** Request berbagi satu thread, sehingga state per-request disimpan di `AsyncLocalStorage`, yang mengikuti request melewati `await`. Lihat [Async local storage](/recipes/async-local-storage).

**Dependency injection berjalan pada metadata decorator.** Compiler TypeScript mencatat tipe parameter constructor dari class yang didekorasi (`emitDecoratorMetadata`), dan Nest membacanya saat aplikasi dimulai. Tidak ada classpath scanning, tidak ada bytecode generation, dan tidak ada proxy. Interface dan argumen tipe generik tidak bertahan melewati kompilasi, itulah sebabnya injection menggunakan class, abstract class, atau token. Keuntungan dari tidak adanya proxy adalah tidak ada jebakan self-invocation: sebuah method yang memanggil method lain di class yang sama berperilaku seperti pemanggilan method biasa.

**Tipe adalah pemeriksaan saat compile-time.** Jackson membuat class yang dideklarasikan handler dan Bean Validation memeriksanya. Di Nest, body request adalah JSON biasa, dan hanya [validation pipe](/application/validation) yang memeriksa serta mengonversinya. Hal yang sama berlaku untuk apa pun yang melintasi batas proses: baris database, pesan antrean, response dari layanan lain.

**Decorator adalah fungsi.** Anotasi Java adalah metadata pasif yang dibaca framework melalui refleksi. Decorator TypeScript adalah fungsi yang dijalankan saat class didefinisikan, dan decorator Nest menggunakannya untuk mencatat metadata yang dibacanya nanti. Nest menggunakan `experimentalDecorators` milik TypeScript, yang sudah diaktifkan oleh proyek hasil generate untuk Anda.

**Angka adalah double.** Tipe `number` JavaScript adalah float 64-bit, dan tidak ada `BigDecimal`. Simpan nilai uang dalam satuan sen bilangan bulat (integer), atau gunakan library desimal dan tipe `numeric` database Anda, yang sebagian besar driver kembalikan sebagai string.

**ES module dan npm.** Package Nest 12 adalah ES module, dan proyek yang dibuat sebagai ESM mengimpor file lokal dengan ekstensi `.js`, bahkan dari file `.ts`, karena itulah nama file hasil kompilasinya. npm dan `package.json` menggantikan Maven atau Gradle, `tsc` atau [SWC](/recipes/swc) menggantikan `javac`, dan output build adalah JavaScript biasa yang berjalan di Node.js, tanpa JVM yang perlu disetel. Lihat [Package ESM](/migration-guide#esm-packages).

**Lebih sedikit keputusan yang diambil untuk Anda oleh classpath.** Tidak ada yang dikonfigurasi hanya karena sebuah package terpasang. Setiap module yang Anda gunakan diimpor dan dikonfigurasi di dalam kode, sehingga apa yang dilakukan aplikasi saat startup dapat dibaca dari module-module-nya.
