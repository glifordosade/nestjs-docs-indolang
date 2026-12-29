### Beralih dari Django

Nest mencakup sebagian besar hal yang dibutuhkan pengembang Django di backend: app menjadi module, view menjadi controller, serializer menjadi DTO yang tervalidasi, dan proses masuk, izin, email, penyimpanan file, terjemahan, background job, caching, serta rate limiting disediakan oleh package pihak pertama. Yang berubah adalah bahasanya, TypeScript, runtime-nya, Node.js, dan satu kebiasaan: Nest dipecah menjadi beberapa package yang Anda instal dan impor, serta tidak menyertakan ORM maupun panel admin bawaan.

Halaman ini memetakan konsep Django dan Django REST Framework ke padanannya di Nest, dengan potongan kode singkat berdampingan. Halaman ini diakhiri dengan [apa yang berbeda](/migrating/django#apa-yang-berbeda), yang lebih penting daripada sekadar sintaksis.

#### Sekilas

| Django | Nest | Baca selengkapnya |
| --- | --- | --- |
| `django-admin startproject`, `manage.py runserver` | `nest new`, `npm run start:dev` | [Langkah pertama](/first-steps) |
| App dan `INSTALLED_APPS` | Module dan `imports`-nya | [Module](/modules) |
| Model dan `makemigrations` / `migrate` | Schema Drizzle atau TypeORM dan alat migrasinya | [Drizzle](/data/drizzle), [TypeORM](/data/typeorm) |
| View, viewset, dan `urls.py` | Controller dengan route decorator | [Controller](/controllers) |
| Form dan serializer DRF | Pipe, dengan DTO class-validator atau Standard Schema seperti Zod | [Validasi](/application/validation) |
| Membentuk response dengan serializer | Kembalikan objek biasa, atau `ClassSerializerInterceptor` | [Serialisasi](/application/serialization) |
| Middleware | Middleware, guard, dan interceptor | [Middleware](/middleware) |
| `django.contrib.auth`, session, `login_required` | `@nestjs/authentication` | [Autentikasi](/security/authentication) |
| Izin, class izin DRF | Kebijakan `@nestjs/authorization` | [Otorisasi](/security/authorization) |
| `settings.py` dan variabel lingkungan | `@nestjs/config` | [Konfigurasi](/application/configuration) |
| `send_mail()`, `EmailMessage` | `@nestjs/mail` | [Mail](/application/mail) |
| `default_storage`, django-storages | `@nestjs/storage` | [Penyimpanan file](/application/file-storage) |
| `gettext`, file `.po`, `LocaleMiddleware` | `@nestjs/i18n` | [Internasionalisasi](/application/i18n) |
| Tugas Celery | `@nestjs/bullmq` | [Queue](/application/queues) |
| Celery beat | `@nestjs/schedule`, dengan `@nestjs/locks` | [Penjadwalan tugas](/application/task-scheduling) |
| Signal | `@nestjs/event-emitter` | [Event](/application/events) |
| `transaction.on_commit()` | `@nestjs/outbox` | [Outbox](/reliability/outbox) |
| Framework cache, `cache_page` | `@nestjs/cache-manager` | [Caching](/data/caching) |
| Throttling DRF | `@nestjs/throttler` | [Rate limiting](/security/rate-limiting) |
| `CsrfViewMiddleware` | `app.enableCsrfProtection()` | [Perlindungan CSRF](/security/csrf) |
| Template dan `render()` | View engine dan `@Render()` | [Model-View-Controller](/http/mvc) |
| Perintah manajemen, `manage.py shell` | Aplikasi standalone, nest-commander, REPL | [Aplikasi standalone](/standalone-applications) |
| `TestCase`, `APIClient` | `@nestjs/testing` dan Supertest | [Pengujian](/fundamentals/testing) |
| drf-spectacular | `@nestjs/swagger` | [OpenAPI](/openapi/introduction) |
| Django Channels | Gateway | [Gateway](/websockets/gateways) |
| Admin | Tidak ada padanan | [Admin](/migrating/django#admin) |

#### Mulai proyek

`django-admin startproject` membuat proyek dan `manage.py startapp` menambahkan aplikasi. Nest CLI melakukan keduanya:

```bash
$ npm i -g @nestjs/cli
$ nest new orders-api
$ cd orders-api
$ nest generate resource orders
```

`npm run start:dev` menjalankan aplikasi dan memulai ulang saat sebuah berkas berubah, seperti `runserver`. `nest generate resource orders` membuat module dengan controller, service, DTO, dan berkas pengujian, hal yang paling dekat dengan `startapp` ditambah viewset DRF. Lihat [Penggunaan CLI](/cli/usages).

Titik masuk aplikasi Nest adalah `main.ts`, yang menjalankan peran `manage.py runserver` dan `wsgi.py` sekaligus:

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

#### Aplikasi menjadi module

Proyek Django mencantumkan aplikasinya di `INSTALLED_APPS`, dan Django menemukan model, URL, dan templatnya berdasarkan konvensi. Aplikasi Nest adalah pohon **module**, dan masing-masing mencantumkan apa saja yang dikandungnya:

```typescript
@@filename(orders/orders.module)
import { Module } from '@nestjs/common';
import { OrdersController } from './orders.controller.js';
import { OrdersService } from './orders.service.js';

@Module({
  controllers: [OrdersController],
  providers: [OrdersService],
  exports: [OrdersService],
})
export class OrdersModule {}
```

Root module mengimpor feature module, seperti `INSTALLED_APPS` yang mencantumkan aplikasi:

```typescript
@@filename(app.module)
import { Module } from '@nestjs/common';
import { OrdersModule } from './orders/orders.module.js';
import { ProductsModule } from './products/products.module.js';

@Module({
  imports: [OrdersModule, ProductsModule],
})
export class AppModule {}
```

Tidak ada yang ditemukan secara otomatis. Controller yang tidak tercantum dalam `controllers` milik sebuah module tidak melayani route apa pun, dan provider yang tidak tercantum tidak dapat diinjeksikan.

Module juga merupakan batasan yang tidak dimiliki aplikasi Django. Di Django, aplikasi mana pun dapat mengimpor model aplikasi lain. Di Nest, provider hanya terlihat di dalam module miliknya sendiri, kecuali module tersebut mencantumkannya di `exports` dan module lain menambahkan module itu ke `imports`-nya. Lihat [Module](/modules).

##### Service dan dependency injection

Django tidak memiliki dependency injection: sebuah view mengimpor model dan fungsi yang dibutuhkannya. Kode Nest berada di dalam **provider**, class yang didekorasi dengan `@Injectable()`, dan Nest membuatnya lalu meneruskannya ke constructor yang memintanya:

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

`private readonly` di dalam constructor mendeklarasikan dan menetapkan field dalam satu langkah. Logika bisnis yang disimpan proyek Django di dalam fat model atau `services.py` diletakkan di dalam provider seperti ini, dan pengujian mengganti dependensinya tanpa melakukan patching pada impor. Lihat [Provider](/providers).

#### Model dan migrasi

Nest tidak memiliki ORM sendiri. Integrasi pihak pertamanya adalah [Drizzle](/data/drizzle), tempat schema berupa TypeScript dan query terbaca seperti SQL, serta [TypeORM](/data/typeorm), tempat model berupa class berdekorator, lebih dekat dengan Django. [Prisma](/data/prisma), [MikroORM](/data/mikroorm), dan [Mongoose](/data/mongodb) juga dapat digunakan.

Model Django:

```python
# orders/models.py
class Order(models.Model):
    class Status(models.TextChoices):
        PENDING = "pending"
        PAID = "paid"
        SHIPPED = "shipped"

    customer = models.ForeignKey(Customer, on_delete=models.CASCADE)
    status = models.CharField(
        max_length=16, choices=Status.choices, default=Status.PENDING
    )
    total_cents = models.IntegerField()
    created_at = models.DateTimeField(auto_now_add=True)
```

Tabel yang sama dengan Drizzle:

```typescript
@@filename(database/schema)
import { integer, pgEnum, pgTable, timestamp, uuid } from 'drizzle-orm/pg-core';

export const orderStatus = pgEnum('order_status', [
  'pending',
  'paid',
  'shipped',
]);

// `customers` is declared in this file too.
export const orders = pgTable('orders', {
  id: uuid().primaryKey().defaultRandom(),
  customerId: uuid('customer_id')
    .notNull()
    .references(() => customers.id, { onDelete: 'cascade' }),
  status: orderStatus().notNull().default('pending'),
  totalCents: integer('total_cents').notNull(),
  createdAt: timestamp('created_at').notNull().defaultNow(),
});

export type Order = typeof orders.$inferSelect;
```

`makemigrations` menjadi `npx drizzle-kit generate`, yang menulis berkas migrasi SQL dari perubahan pada schema, dan `migrate` menjadi `npx drizzle-kit migrate`. Dengan TypeORM, `migration:generate` dan `migration:run` melakukan hal yang sama. Lihat [Migrasi](/data/drizzle#migrasi).

Daftarkan basis data satu kali, di root module:

```typescript
@@filename(app.module)
import { DrizzleModule } from '@nestjs/drizzle';
import { drizzle } from 'drizzle-orm/node-postgres';
import * as schema from './database/schema.js';

@Module({
  imports: [
    DrizzleModule.forRootAsync({
      useFactory: () => ({
        drizzle,
        connection: process.env.DATABASE_URL!,
        schema,
      }),
    }),
  ],
})
export class AppModule {}
```

Query berjalan melalui basis data yang diinjeksikan. `Order.objects.filter(customer_id=..., status="pending")` menjadi:

```typescript
@@filename(orders/orders.repository)
import { Injectable } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, desc, eq } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { orders } from '../database/schema.js';

@Injectable()
export class OrdersRepository {
  constructor(@InjectDrizzle() private readonly db: NodePgDatabase) {}

  findPending(customerId: string) {
    return this.db
      .select()
      .from(orders)
      .where(
        and(eq(orders.customerId, customerId), eq(orders.status, 'pending')),
      )
      .orderBy(desc(orders.createdAt));
  }
}
```

Query dijalankan saat di-await. Tidak ada `QuerySet` lazy yang dievaluasi belakangan oleh templat, sehingga tidak ada yang melakukan query ke basis data secara tidak sengaja, dan masalah N+1 muncul di kode Anda sendiri, tempat Anda dapat melihatnya: muat baris terkait dengan join atau dengan relational query milik Drizzle, seperti yang dilakukan `select_related()` dan `prefetch_related()`. Lihat [Relasi](/data/drizzle#relasi).

`transaction.atomic()` menjadi callback. Query-nya di-commit saat resolve dan di-rollback saat melempar error:

```typescript
@@filename(orders/orders.repository)
async place(customerId: string, items: NewOrderItem[]) {
  return this.db.transaction(async (tx) => {
    const [order] = await tx
      .insert(orders)
      .values({ customerId, totalCents: sumOf(items) })
      .returning();
    await tx
      .insert(orderItems)
      .values(items.map((item) => ({ ...item, orderId: order.id })));
    return order;
  });
}
```

Query yang termasuk dalam transaksi dijalankan melalui `tx`, bukan melalui basis data yang diinjeksikan. Lihat [Transaksi Drizzle](/data/drizzle#transaksi-drizzle).

#### View dan URL menjadi controller

Sebuah viewset Django REST Framework beserta router-nya:

```python
# orders/views.py
class OrderViewSet(viewsets.ModelViewSet):
    serializer_class = OrderSerializer
    permission_classes = [IsAuthenticated]

    def get_queryset(self):
        return Order.objects.filter(customer=self.request.user.customer)

# urls.py
router = DefaultRouter()
router.register("orders", OrderViewSet, basename="order")
urlpatterns = [path("api/", include(router.urls))]
```

Di Nest, sebuah **controller** mendeklarasikan route-nya dengan decorator, sehingga tidak ada `urls.py`:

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
import type { User } from '../users/user.js';
import { CreateOrderDto } from './create-order.dto.js';
import { OrdersService } from './orders.service.js';

@Controller('orders')
export class OrdersController {
  constructor(private readonly ordersService: OrdersService) {}

  @Get()
  findAll(@CurrentUser() user: User) {
    return this.ordersService.findForCustomer(user.id);
  }

  @Get(':id')
  findOne(@CurrentUser() user: User, @Param('id', ParseUUIDPipe) id: string) {
    return this.ordersService.findOne(user, id);
  }

  @Post()
  create(@CurrentUser() user: User, @Body() dto: CreateOrderDto) {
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

- `@Controller('orders')` adalah awalan URL, dan setiap method decorator menambahkan path. Parameter route ditulis `:id`, sedangkan Django menggunakan path converter di dalam tanda kurung sudut. Awalan global seperti `api` diatur satu kali dengan `app.setGlobalPrefix('api')`.
- Parameter route dan query tiba sebagai string. Sebuah pipe seperti `ParseUUIDPipe` atau `ParseIntPipe` mengonversi dan memeriksanya, seperti path converter.
- Handler `POST` menjawab `201 Created` secara bawaan, dan setiap method lainnya `200 OK`. `@HttpCode()` mengubahnya.
- Handler mengembalikan body, dan Nest menserialisasinya sebagai JSON. Handler dapat berupa `async`. Tidak ada objek `Response` yang perlu dibangun: atur header dengan `@Header()`, dan lempar exception untuk status error.
- `get_object_or_404()` menjadi `throw new NotFoundException()` di dalam service. `HttpException` dan subclass-nya, seperti `ConflictException` dan `ForbiddenException`, menjadi response error JSON beserta statusnya. Exception lain menjadi `500`. Lihat [Exception filter](/exception-filters).
- Dengan `@nestjs/authentication`, setiap route memerlukan pengguna yang sudah masuk kecuali ditandai `@Public()`, sehingga `IsAuthenticated` menjadi bawaan alih-alih sebuah pengaturan. Lihat [Pengguna, masuk, dan izin](/migrating/django#pengguna-masuk-dan-izin).

Tidak ada generic viewset: kelima method di atas adalah keseluruhan `ModelViewSet`, yang ditulis secara eksplisit. `nest generate resource` menulis boilerplate tersebut untuk Anda. Paginasi dan pemfilteran adalah parameter yang Anda baca dan teruskan ke query.

#### Serializer menjadi DTO dan pipe

Serializer DRF memvalidasi input dan membentuk output. Di Nest, keduanya adalah dua tugas terpisah.

Input divalidasi oleh **pipe**. Deskripsikan body dengan library [Standard Schema](https://standardschema.dev/) seperti Zod, dan tipe parameter akan disimpulkan dari schema tersebut:

```python
# orders/serializers.py
class OrderItemSerializer(serializers.Serializer):
    product_id = serializers.UUIDField()
    quantity = serializers.IntegerField(min_value=1, max_value=20)

class CreateOrderSerializer(serializers.Serializer):
    items = OrderItemSerializer(many=True, allow_empty=False)
    note = serializers.CharField(max_length=500, required=False)
```

Aturan yang sama sebagai schema Zod, yang juga memberikan tipe DTO:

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

export type CreateOrderDto = z.infer<typeof createOrderSchema>;
```

Ikat `StandardSchemaValidationPipe` satu kali untuk seluruh aplikasi, dan teruskan schema dengan opsi `schema` milik `@Body()`:

```typescript
@@filename(orders/orders.controller)
@Post()
create(
  @CurrentUser() user: User,
  @Body({ schema: createOrderSchema }) dto: CreateOrderDto,
) {
  return this.ordersService.place(user, dto);
}
```

Body yang tidak valid mendapatkan `400 Bad Request` yang mencantumkan setiap aturan yang gagal, seperti yang dilakukan `serializer.is_valid(raise_exception=True)`. Sebagai alternatif, tulis DTO sebagai class dengan decorator [class-validator](https://github.com/typestack/class-validator) dan ikat `ValidationPipe`. Cara itu lebih dekat dengan class serializer deklaratif. Lihat [Validasi](/application/validation) untuk kedua pipe tersebut.

> warning **Peringatan** Tipe TypeScript tidak ada saat runtime, sehingga anotasi tipe saja tidak memvalidasi apa pun. Tanpa validation pipe, `@Body() dto: CreateOrderDto` menerima JSON apa pun yang dikirim klien. Ikat salah satu pipe tersebut secara global.

Output tidak memerlukan serializer. Handler mengembalikan objek biasa, dan JSON-nya menjadi response. Untuk mengecualikan field, seperti hash kata sandi, jangan memilihnya, atau kembalikan objek tanpa field tersebut. Jika handler Anda mengembalikan instance class, `ClassSerializerInterceptor` menerapkan `@Exclude()` dan `@Expose()` dari class-transformer, hal yang paling dekat dengan `fields` milik serializer. Lihat [Serialisasi](/application/serialization).

#### Middleware, guard, dan interceptor

Middleware Django membungkus seluruh request. Nest membagi peran tersebut ke dalam komponen yang berjalan dalam urutan ini:

| Nest | Berjalan | Padanan Django |
| --- | --- | --- |
| [Middleware](/middleware) | Sebelum routing, dengan request dan response mentah | `process_request` milik middleware |
| [Guard](/guards) | Setelah routing, untuk memutuskan apakah handler dijalankan | `login_required`, class izin DRF |
| [Interceptor](/interceptors) | Di sekitar handler, dengan akses ke hasilnya | Middleware yang membungkus `get_response`, decorator pada view |
| [Pipe](/pipes) | Pada setiap argumen, sebelum handler | Validasi form dan serializer |
| [Exception filter](/exception-filters) | Saat apa pun di atas melempar error | `process_exception` milik middleware, exception handler DRF |

Guard dan interceptor mengetahui controller dan method mana yang akan dijalankan, yang tidak diketahui middleware Django, sehingga keduanya dapat membaca decorator pada handler, seperti `@Public()`.

#### Pengguna, masuk, dan izin

`django.contrib.auth` memberi proyek model `User`, hashing kata sandi, sesi, dan tabel izin. `@nestjs/authentication` menyediakan bagian autentikasi masuk, dan menyerahkan pengelolaan pengguna kepada Anda.

- **Pengguna adalah tabel Anda.** Package ini tidak pernah membacanya. Ia meminta pengguna berdasarkan id kepada kode Anda, dan pengguna Anda adalah tipe apa pun yang didefinisikan aplikasi Anda. Tidak ada `AbstractUser` untuk di-extend dan tidak ada penggantian `AUTH_USER_MODEL`.
- **Kata sandi** di-hash dengan `PasswordHasher`, menggunakan scrypt pada parameter OWASP, menggantikan peran `make_password()` dan `check_password()`. `verify()` membutuhkan waktu yang sama untuk email yang tidak dikenal maupun kata sandi yang salah, dan `needsRehash()` memberi tahu Anda kapan harus meningkatkan hash lama, seperti yang dilakukan Django saat masuk.
- **Sesi** berada di sisi server, dalam cookie `HttpOnly` yang aman, seperti `django.contrib.sessions` dengan backend basis data. `SignInService.signIn()` adalah padanan dari `login()`. Package ini menyimpan sesi di basis data Anda melalui store yang Anda implementasikan sesuai antarmukanya, sedangkan Django membuat tabelnya untuk Anda.
- **Setiap route tertutup** sejak module didaftarkan. `@Public()` membukanya, yang membalik perilaku `login_required`. `@CurrentUser()` menginjeksikan pengguna, seperti `request.user`.
- **Alur yang diserahkan Django ke django-allauth** sudah tersedia bersama package ini: verifikasi email, tautan pengaturan ulang kata sandi, autentikasi dua faktor TOTP, magic link, masuk dengan Google dan penyedia OpenID Connect lainnya, access token dan refresh token, serta API key.

Tutorial di [Autentikasi](/security/authentication) membangun pendaftaran dan masuk langkah demi langkah.

Izin adalah kode, bukan baris tabel. Django menyimpan `add_order`, `change_order`, dan sejenisnya per model, menetapkannya ke grup, dan memeriksanya dengan `has_perm()`. `@nestjs/authorization` menggantikan itu semua, serta class izin DRF, dengan **policy**: class yang method-nya memutuskan apakah seorang pengguna boleh melakukan sesuatu.

```python
# orders/permissions.py
class IsOrderOwnerOrStaff(permissions.BasePermission):
    def has_object_permission(self, request, view, obj):
        user = request.user
        return user.is_staff or obj.customer_id == user.customer.id
```

Pemeriksaan yang sama sebagai policy, dengan pengembalian dana khusus staf di sampingnya:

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

Pemeriksaan yang hanya membutuhkan pengguna diletakkan pada route dengan `@Can(OrderPolicy, 'refund')`. Pemeriksaan yang membutuhkan record, padanan dari `has_object_permission()`, diletakkan di dalam service, setelah record dimuat:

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

`authorize()` melempar error saat policy menolak, yang menjawab `403`, atau `401` untuk tamu. Seperti authentication guard, authorization guard menolak secara bawaan, sehingga route yang tidak mendeklarasikan pemeriksaan bersifat tertutup. Peran dan grup adalah field dari pengguna Anda, disimpan sesuai keputusan aplikasi Anda. Lihat [Otorisasi](/security/authorization), dan [tutorial multi-tenant SaaS](/tutorials/multi-tenant-saas) untuk organisasi, anggota, dan peran.

#### Pengaturan menjadi konfigurasi

`settings.py` adalah kode Python yang dijalankan saat startup, dan sering kali membaca `os.environ`. `@nestjs/config` membaca berkas `.env` dan variabel lingkungan, dengan nilai dari lingkungan mengungguli isi berkas, serta memvalidasinya sebelum aplikasi dimulai:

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
        SMTP_URL: z.url(),
        DEBUG: z.stringbool().default(false),
      }),
    }),
  ],
})
export class AppModule {}
```

Sebuah pengaturan dibaca dengan `ConfigService.get()`, atau `getOrThrow()` untuk pengaturan yang wajib ada, tempat kode Django biasanya mengimpor `settings`. Tidak ada objek pengaturan global: setiap module yang membutuhkan konfigurasi meng-inject `ConfigService` atau namespace bertipe yang dibuat dengan `registerAs()`. Lihat [Konfigurasi](/application/configuration).

#### Email

`send_mail()` dan `EmailMessage` menjadi `Mailer` dari `@nestjs/mail`. Email adalah sebuah class yang me-render subjek dan template, padanan dari `render_to_string()` yang diikuti oleh `send_mail()`:

```python
# orders/emails.py
def send_order_confirmation(order):
    html = render_to_string("emails/order_confirmation.html", {"order": order})
    send_mail(
        f"Your order #{order.number}",
        strip_tags(html),
        None,
        [order.customer.email],
        html_message=html,
    )
```

Di Nest, class email mengembalikan subjek, nama template, dan nilai-nilai yang dibaca oleh template tersebut:

```typescript
@@filename(notifications/order-confirmation.mail)
import { Injectable } from '@nestjs/common';
import type { Mailable } from '@nestjs/mail';
import type { Order } from '../orders/order.js';

@Injectable()
export class OrderConfirmationMail implements Mailable<{ order: Order }> {
  render({ order }: { order: Order }) {
    return {
      subject: `Your order #${order.number}`,
      template: 'order-confirmation',
      context: { order },
    };
  }
}
```

Sebuah service mengirimkannya dengan `mailer.send()`, dan tipe dari `data` berasal dari class email tersebut:

```typescript
@@filename(orders/orders.service)
await this.mailer.send(OrderConfirmationMail, {
  to: { name: customer.name, address: customer.email },
  data: { order },
});
```

Template melakukan escape terhadap setiap nilai, seperti yang dilakukan Django. `FileMailTransport` menulis setiap email ke sebuah berkas di lingkungan development, seperti backend email berbasis berkas, sedangkan transport SMTP dan Resend mengirimkannya di produksi. Dalam pengujian, `InMemoryMailTransport` menyimpan setiap email, seperti `django.core.mail.outbox`. Lihat [Email](/application/mail).

#### Berkas

`default_storage` dan django-storages menjadi **disk** dari `@nestjs/storage`: folder lokal, S3, atau penyimpanan yang kompatibel dengan S3 seperti R2, di balik satu API. `default_storage.save()` menjadi `put()`, `.url()` tetap menjadi `url()`, dan tautan S3 yang ditandatangani menjadi `signedUrl()`:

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

Unggahan di-stream langsung ke disk dengan `uploadToDisk()`, alih-alih melewati memori seperti yang dilakukan unggahan `FileField`. Lihat [Penyimpanan berkas](/application/file-storage).

#### Terjemahan

`gettext` dan berkas `.po` menjadi `@nestjs/i18n`, dengan katalog JSON per locale dan namespace. `_("Order not found")` menjadi kunci bertipe, sehingga kunci yang salah ketik akan gagal dikompilasi:

```typescript
@@filename(orders/orders.service)
throw new NotFoundException(this.i18n.t('orders.notFound', { args: { id } }));
```

Bentuk jamak mengikuti aturan masing-masing bahasa, seperti `ngettext()`. Locale berasal dari header `Accept-Language`, parameter query, cookie, atau bahasa yang disimpan pengguna—tugas dari `LocaleMiddleware`—dan pesan validasi serta exception juga ikut diterjemahkan. Lihat [Internasionalisasi](/application/i18n).

#### Tugas latar belakang, jadwal, dan sinyal

Tugas Celery menjadi sebuah job pada queue BullMQ yang berjalan di atas Redis:

```python
# orders/tasks.py
@shared_task
def generate_invoice(order_id):
    ...

generate_invoice.delay(order.id)
```

Di Nest, sebuah class processor mengambil job dari queue tersebut:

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

Sebuah service menambahkan job ke queue yang di-inject-nya, seperti yang dilakukan `delay()` di Celery:

```typescript
@@filename(orders/orders.service)
// constructor(@InjectQueue('invoices') private readonly invoices: Queue) {}
await this.invoices.add('generate', { orderId: order.id });
```

Processor adalah sebuah provider, sehingga ia meng-inject service seperti class lainnya. Worker berjalan di dalam proses aplikasi, atau di proses terpisah yang menjalankan module yang sama. Lihat [Queue](/application/queues).

Celery beat menjadi `@Cron()` dari `@nestjs/schedule`, pada method dari provider mana pun. Method terjadwal dijalankan di setiap instance aplikasi, jadi tambahkan `@OnOneInstance()` dari `@nestjs/locks` jika hanya satu instance yang seharusnya menjalankannya. Lihat [Penjadwalan tugas](/application/task-scheduling) dan [Distributed locks](/reliability/locks).

Sinyal menjadi event: `EventEmitter2.emit()` dan `@OnEvent()` dari `@nestjs/event-emitter`. Tidak ada sinyal model seperti `post_save`, karena tidak ada lapisan model yang mengirimkannya. Pancarkan event dari service yang menyimpan baris tersebut. Lihat [Event](/application/events).

`transaction.on_commit()` adalah cara yang umum untuk mengirim email atau memasukkan job ke queue hanya setelah pesanan tersimpan. `@nestjs/outbox` melangkah lebih jauh: ia menulis pesan dalam transaksi yang sama dengan pesanan, dan mengirimkannya setelah commit, mencoba ulang hingga terkirim, meskipun proses berhenti di tengah jalan. Lihat [Outbox](/reliability/outbox).

#### Caching, rate limiting, dan CSRF

- **Caching**: `@nestjs/cache-manager` menyediakan cache yang dapat di-inject dengan `get()`, `set()`, dan `del()`, seperti `django.core.cache`, dan `CacheInterceptor` menyimpan response ke cache, seperti `cache_page`. Lihat [Caching](/data/caching).
- **Rate limiting**: `@nestjs/throttler` membatasi request per klien dan rentang waktu, seperti class throttle di DRF, dengan `@Throttle()` dan `@SkipThrottle()` per route. Lihat [Rate limiting](/security/rate-limiting).
- **CSRF**: `app.enableCsrfProtection()` menolak request yang mengubah state dari origin lain, dinilai berdasarkan header `Sec-Fetch-Site` dan `Origin`, sehingga formulir dan klien API tidak memerlukan token. Lihat [Perlindungan CSRF](/security/csrf).

#### Template

Sebagian besar aplikasi Nest adalah API, dengan halaman-halaman yang di-render oleh frontend. Untuk me-render HTML di server seperti yang dilakukan view Django, atur view engine seperti Handlebars, lalu kembalikan konteks template dari handler yang diberi decorator `@Render()`:

```typescript
@@filename(products/products.controller)
@Get(':slug')
@Render('products/detail')
findOne(@Param('slug') slug: string) {
  return this.productsService.findBySlug(slug);
}
```

Lihat [Model-View-Controller](/http/mvc).

#### Perintah manajemen dan shell

Perintah manajemen menjadi sebuah skrip yang memulai module-module aplikasi tanpa server HTTP, yaitu **aplikasi standalone**:

```typescript
@@filename(scripts/close-stale-carts)
import { NestFactory } from '@nestjs/core';
import { AppModule } from '../app.module.js';
import { CartsService } from '../carts/carts.service.js';

const app = await NestFactory.createApplicationContext(AppModule);
await app.get(CartsService).closeStale();
await app.close();
```

Untuk perintah dengan argumen, opsi, dan teks bantuan seperti yang diberikan oleh `BaseCommand`, gunakan [nest-commander](/recipes/nest-commander). `manage.py shell` menjadi [REPL](/recipes/repl), tempat setiap provider aplikasi langsung tersedia: `await get(OrdersService).findOne(...)`. Lihat [Aplikasi standalone](/standalone-applications).

#### Admin

Nest tidak memiliki admin. Ini adalah satu-satunya fitur bawaan Django yang tidak memiliki padanan, dan merupakan perbedaan terbesar bagi tim yang menjalankan operasional back office mereka di admin Django. Opsi yang biasa digunakan adalah:

- Panel admin pihak ketiga. [AdminJS](https://adminjs.co/) memiliki integrasi dengan Nest.
- GUI basis data bagi mereka yang hanya melihat dan memperbaiki baris data.
- Halaman internal di frontend Anda, menggunakan API dan kebijakan yang sama dengan bagian aplikasi lainnya, sehingga tetap mempertahankan satu model izin.

#### Pengujian

`TestCase` dan `APIClient` milik Django menjadi testing module dan [Supertest](https://github.com/ladjs/supertest). Pengujian ini hanya membuat controller tersebut, dengan service tiruan:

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
  const ordersService = { findForCustomer: vi.fn() };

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
    ordersService.findForCustomer.mockResolvedValue([]);
    await request(app.getHttpServer()).get('/orders').expect(200, []);
  });
});
```

Untuk menguji keseluruhan aplikasi, impor `AppModule` dan ganti provider dengan `overrideProvider()`. Nest tidak membuat basis data pengujian untuk Anda seperti yang dilakukan test runner Django: arahkan `DATABASE_URL` ke basis data pengujian, terapkan migrasi sebelum pengujian dijalankan, dan kosongkan tabel di antara pengujian. Proyek baru menggunakan [Vitest](https://vitest.dev/) sebagai test runner. Lihat [Pengujian](/fundamentals/testing).

#### OpenAPI dan pemeriksaan kesehatan

drf-spectacular menjadi `@nestjs/swagger`, yang membangun dokumen dari controller, DTO, dan schema Zod serta menyajikan Swagger UI, padanan dari browsable API milik DRF. Lihat [OpenAPI](/openapi/introduction).

Endpoint kesehatan berasal dari `@nestjs/terminus`, dengan indikator untuk basis data, dependensi HTTP, disk, dan memori. Lihat [Pemeriksaan kesehatan](/reliability/terminus). Untuk trace, error, dan metrik dari aplikasi yang sedang berjalan, lihat [NestJS Observe](/observability/overview).

#### Apa yang berbeda

Pemetaan di atas berlaku untuk struktur. Berikut adalah perbedaan yang mengubah cara Anda menulis kode.

**Satu proses melayani banyak request sekaligus.** Deployment Django menjalankan beberapa proses worker atau thread di bawah Gunicorn atau uWSGI, dan masing-masing menangani satu request pada satu waktu. Node.js menjalankan kode Anda di satu thread, dan selagi sebuah request menunggu basis data, request lain tetap berjalan. Driver basis data dan klien HTTP bersifat asinkron, sehingga I/O menggunakan `await`, seperti pada async view di Django namun di mana-mana. `await` yang terlupakan tidak akan memblokir: kode akan terus berjalan sebelum query selesai. Pekerjaan yang berat di CPU dalam sebuah handler, seperti mengubah ukuran gambar, akan menghambat setiap request lain di dalam proses tersebut, jadi pindahkan ke [queue](/application/queues) atau worker thread, dan jalankan beberapa proses atau kontainer untuk memanfaatkan beberapa core.

**Tidak ada thread-local request.** Kode di luar handler tidak dapat mengakses request melalui variabel global. Teruskan data pengguna ke service, atau baca state per-request dari `AsyncLocalStorage`, yang mengikuti request melewati setiap `await`. Lihat [Async local storage](/recipes/async-local-storage).

**Semuanya dihubungkan secara eksplisit.** Django menemukan model, class admin, perintah manajemen, dan template berdasarkan konvensi, dan sebuah aplikasi langsung bekerja begitu dimasukkan ke `INSTALLED_APPS`. Di Nest, tidak ada yang dikonfigurasi hanya karena sebuah package terpasang, dan tidak ada yang berjalan hanya karena sebuah berkas ada: setiap module harus diimpor, dan setiap controller serta provider harus didaftarkan. Apa yang dilakukan aplikasi saat startup dapat dibaca dari module-module-nya.

**Fitur bawaan berupa package terpisah.** Django adalah satu package yang dirilis secara utuh. Core Nest dan setiap package pihak pertama dipasang secara terpisah dengan npm, sehingga sebuah proyek hanya membawa apa yang digunakannya. Tingkatkan versinya secara bersamaan, karena semuanya dirilis untuk versi mayor Nest yang sama.

**Tipe adalah pemeriksaan pada waktu kompilasi.** Anotasi tipe mendeskripsikan bentuk data yang Anda harapkan, dan kompiler memeriksa kode Anda terhadapnya. Ia tidak memeriksa apa pun saat runtime: body request, baris basis data dari query mentah, atau pesan queue adalah apa pun yang dikirimkan. Hanya [validation pipe](/application/validation) atau schema yang memeriksa data di batas aplikasi.

**Decorator adalah fungsi.** `@Controller()` dan `@Injectable()` terlihat seperti decorator Python, dan keduanya memang fungsi, tetapi tidak membungkus class: keduanya mencatat metadata yang dibaca Nest saat aplikasi dimulai. Dependency injection membaca tipe parameter konstruktor yang dicatat oleh kompiler TypeScript (`emitDecoratorMetadata`), yang diaktifkan secara otomatis oleh proyek yang dihasilkan.

**Angka adalah bilangan desimal presisi ganda (double).** Tipe `number` di JavaScript adalah float 64-bit, dan tidak ada `Decimal`. Simpan nilai uang dalam satuan sen berupa bilangan bulat, atau gunakan library desimal dan tipe `numeric` basis data Anda, yang oleh sebagian besar driver dikembalikan sebagai string.

**ES module dan npm.** Package Nest 12 adalah ES module, dan proyek yang dihasilkan sebagai ESM mengimpor berkas lokal dengan ekstensi `.js`, bahkan dari berkas `.ts`, karena itulah nama berkas hasil kompilasinya. npm dan `package.json` menggantikan pip serta `requirements.txt` atau `pyproject.toml`, dan `tsc` atau [SWC](/recipes/swc) mengompilasi kode sebelum dijalankan. Lihat [Package ESM](/migration-guide#esm-packages).
