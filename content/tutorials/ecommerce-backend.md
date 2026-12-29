### Membangun backend e-commerce di Node.js

Bangun backend e-commerce di Node.js dengan NestJS dan PostgreSQL: katalog produk, keranjang belanja, dan checkout yang tidak pernah menjual melebihi stok.

Toko ini memiliki katalog produk yang dikelola staf, keranjang untuk setiap pelanggan, dan checkout yang mengubah keranjang menjadi pesanan tanpa pernah menjual lebih dari stok yang tersedia. Sebagian besar backend e-commerce adalah CRUD biasa. Bagian yang tidak biasa adalah saat uang dan stok berpindah tangan, sehingga tutorial ini berfokus di sana: harga dalam bilangan bulat sen, harga yang dibekukan ke dalam setiap pesanan, stok yang dikurangi dalam pernyataan yang sama saat memeriksanya, dan checkout yang tetap aman ketika pelanggan mengeklik ganda atau seribu pelanggan menginginkan barang terakhir.

Di akhir tutorial, API ini akan:

- Membiarkan siapa pun menelusuri dan mencari katalog, dan hanya staf yang membuat serta mengedit produk, dengan [`@nestjs/authorization`](/security/authorization), yang menolak setiap route yang tidak mendeklarasikan siapa yang boleh memanggilnya.
- Menyimpan keranjang per pelanggan dengan harga hari ini, dan menunjukkan baris mana yang tidak dapat dibeli saat ini.
- Melakukan checkout dalam satu transaksi database: mengambil keranjang, mengambil stok, mencatat harga, atau tidak mengubah apa pun sama sekali.
- Membiarkan pelanggan membatalkan pesanan yang belum dikirim, yang mengembalikan stok, dan membiarkan staf mengirimkannya.
- Membuktikan, dalam pengujian terhadap PostgreSQL, bahwa sepuluh pelanggan yang berebut unit terakhir menghasilkan tepat satu pesanan.

Tutorial ini dimulai dari API pada [Build a REST API with JWT authentication](/tutorials/rest-api-jwt-authentication), yang memasukkan pengguna dengan access token dan refresh token, memvalidasi request dengan Zod, dan menyimpan datanya di PostgreSQL melalui Drizzle. Tutorial ini tidak menjelaskan kembali bagian-bagian tersebut.

Berikut adalah endpoint yang ada, beserta bagian yang menambahkan masing-masing:

| Endpoint | Bagian |
| --- | --- |
| `POST /auth/sign-up`, `POST /auth/token`, `POST /auth/token/refresh`, `POST /auth/token/revoke`, `GET /me`, `GET /health/live`, `GET /health/ready` | [Mulai dari API JWT](/tutorials/ecommerce-backend#mulai-dari-api-jwt) |
| `GET /products`, `GET /products/:id`, `POST /products`, `PATCH /products/:id` | [Biarkan staf mengelola katalog](/tutorials/ecommerce-backend#biarkan-staf-mengelola-katalog) |
| `GET /cart`, `PUT /cart/items/:productId`, `DELETE /cart/items/:productId` | [Menyimpan keranjang](/tutorials/ecommerce-backend#menyimpan-keranjang) |
| `POST /orders`, `GET /orders`, `GET /orders/:id` | [Checkout tanpa menjual melebihi stok](/tutorials/ecommerce-backend#checkout-tanpa-menjual-melebihi-stok) |
| `POST /orders/:id/cancel`, `POST /orders/:id/ship` | [Membatalkan dan mengirim pesanan](/tutorials/ecommerce-backend#batalkan-dan-kirim-pesanan) |

> info **Petunjuk** Aplikasi yang sudah selesai tersedia di GitHub sebagai [nestjs/example-ecommerce-backend](https://github.com/nestjs/example-ecommerce-backend), lengkap dengan pengujian dan workflow CI.

#### Mulai dari API JWT

Buat proyek, dan instal semua yang digunakan tutorial ini. Ini adalah package dari tutorial JWT ditambah `@nestjs/authorization`. `nest new` juga menginstal [NestJS Observe SDK](/observability/sdk), `@nestjs/observe`, dan menghubungkannya; berkas-berkas aplikasi itu sendiri tetap mempertahankannya:

```bash
$ npm i -g @nestjs/cli
$ nest new shop-api --minimal
$ cd shop-api
$ npm uninstall @nestjs/platform-express @types/express
$ npm i --save @nestjs/platform-node zod @nestjs/config @nestjs/drizzle drizzle-orm@rc pg @nestjs/authentication @nestjs/authorization @nestjs/throttler @nestjs/swagger @nestjs/terminus
$ npm i --save-dev drizzle-kit@rc @types/pg @nestjs/testing vitest vite
```

Kemudian ambil berkas-berkas berikut dari [tutorial JWT yang sudah selesai](/tutorials/rest-api-jwt-authentication#proses-masuk-pengguna-dengan-jwt), apa adanya:

- `src/config.ts`, `src/main.ts`, `drizzle.config.ts` dan `vitest.config.e2e.ts`
- semua yang berada di bawah `src/auth/`, `src/users/` dan `src/health/`
- `test/refresh-token.store.e2e-spec.ts`

Jangan sertakan `src/notes/` dan folder `drizzle/` dari tutorial JWT: migrasi pertama aplikasi ini berasal dari schema-nya sendiri, di bagian berikutnya. Ganti nama catatan menjadi toko di tempat-tempat yang menyebutkannya: `realm` pada `JwtAuth` dan judul dokumen OpenAPI di `main.ts`. Tambahkan skrip pengujian ke `package.json`:

```json
"test:e2e": "vitest run --config ./vitest.config.e2e.ts"
```

Terakhir, tambahkan URL database dan `JWT_SECRET` ke `.env`, seperti pada tutorial JWT, dengan database milik toko sendiri:

```bash
$ docker run -d --name shop-db -e POSTGRES_PASSWORD=shop -e POSTGRES_DB=shop -p 5432:5432 postgres:17
```

URL-nya diletakkan di `.env`, di sebelah signing secret:

```bash
DATABASE_URL=postgres://postgres:shop@localhost:5432/shop
# Generate with: openssl rand -base64 32
JWT_SECRET=
```

Pelanggan dan staf menggunakan proses masuk yang sama, sehingga seorang pengguna kini memiliki peran:

```typescript
@@filename(src/users/user)
export type Role = 'customer' | 'staff';

export interface User {
  id: string;
  email: string;
  role: Role;
  createdAt: Date;
}
```

`UsersRepository` mengembalikannya bersama kolom-kolom lainnya:

```typescript
@@filename(src/users/users.repository)
// ...
const columns = { id: users.id, email: users.email, role: users.role, createdAt: users.createdAt };
```

Peran tersebut tidak ada di dalam access token. `JwtAuth.validate()` memuat pengguna pada setiap request, sehingga mempromosikan pengguna menjadi staf, atau menurunkannya, langsung berlaku pada request berikutnya, bukan saat token mereka kedaluwarsa.

#### Merancang schema

Seluruh schema, dalam satu berkas. Tabel pengguna dan refresh token berasal dari tutorial JWT, dengan tambahan peran:

```typescript
@@filename(src/database/schema)
import { sql } from 'drizzle-orm';
import { boolean, check, index, integer, jsonb, pgTable, primaryKey, text, timestamp, uuid } from 'drizzle-orm/pg-core';

const at = (name: string) => timestamp(name, { withTimezone: true, mode: 'date' });

export const users = pgTable('users', {
  id: uuid('id').primaryKey().defaultRandom(),
  email: text('email').notNull().unique(),
  passwordHash: text('password_hash').notNull(),
  role: text('role', { enum: ['customer', 'staff'] }).notNull().default('customer'),
  createdAt: at('created_at').notNull().defaultNow(),
});

export const products = pgTable(
  'products',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    name: text('name').notNull(),
    description: text('description').notNull(),
    // Money in integer cents: no floating-point rounding.
    price: integer('price').notNull(),
    stock: integer('stock').notNull(),
    active: boolean('active').notNull().default(true),
    createdAt: at('created_at').notNull().defaultNow(),
  },
  (table) => [
    check('products_price_positive', sql`${table.price} > 0`),
    // The last line of defense against overselling.
    check('products_stock_not_negative', sql`${table.stock} >= 0`),
  ],
);

export const cartItems = pgTable(
  'cart_items',
  {
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    productId: uuid('product_id')
      .notNull()
      .references(() => products.id, { onDelete: 'cascade' }),
    quantity: integer('quantity').notNull(),
  },
  (table) => [primaryKey({ columns: [table.userId, table.productId] })],
);

export const orders = pgTable(
  'orders',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id),
    status: text('status', { enum: ['placed', 'shipped', 'cancelled'] }).notNull(),
    total: integer('total').notNull(),
    createdAt: at('created_at').notNull().defaultNow(),
  },
  (table) => [index('orders_user_id_created_at_idx').on(table.userId, table.createdAt)],
);

// What was bought, at the price it was bought at: later price changes don't rewrite past orders.
export const orderItems = pgTable(
  'order_items',
  {
    orderId: uuid('order_id')
      .notNull()
      .references(() => orders.id, { onDelete: 'cascade' }),
    productId: uuid('product_id')
      .notNull()
      .references(() => products.id),
    name: text('name').notNull(),
    unitPrice: integer('unit_price').notNull(),
    quantity: integer('quantity').notNull(),
  },
  (table) => [primaryKey({ columns: [table.orderId, table.productId] })],
);

// What @nestjs/authentication keeps for refresh tokens, stored by their SHA-256.
export const refreshTokens = pgTable(
  'refresh_tokens',
  {
    id: text('id').primaryKey(),
    familyId: text('family_id').notNull(),
    userId: text('user_id').notNull(),
    createdAt: at('created_at').notNull(),
    expiresAt: at('expires_at').notNull(),
    familyExpiresAt: at('family_expires_at').notNull(),
    usedAt: at('used_at'),
    // A family is revoked when any of its tokens is.
    revoked: boolean('revoked').notNull().default(false),
    claims: jsonb('claims').$type<Record<string, unknown>>(),
  },
  (table) => [
    index('refresh_tokens_family_id_idx').on(table.familyId),
    index('refresh_tokens_user_id_idx').on(table.userId),
    index('refresh_tokens_family_expires_at_idx').on(table.familyExpiresAt),
  ],
);

export type Product = typeof products.$inferSelect;
export type Order = typeof orders.$inferSelect;
export type OrderItem = typeof orderItems.$inferSelect;
```

- **Harga berupa bilangan bulat, dalam sen.** `19.99` tidak dapat disimpan secara tepat sebagai angka floating-point, dan total dari banyak angka tersebut dapat bergeser. `1999` bisa.
- **Item pesanan menyalin nama dan harga produk.** Ketika staf mengubah harga atau mengganti nama produk, pesanan sebelumnya tetap menyimpan nilai yang dibayar pelanggan.
- **Keranjang adalah sebuah tabel dengan key pengguna dan produk.** Mengatur kuantitas satu baris cukup dengan satu upsert, dan produk yang sama tidak dapat muncul dua kali.
- **Produk dinonaktifkan, bukan dihapus.** Item pesanan tetap merujuk kepadanya.
- **`stock` tidak boleh turun di bawah nol.** Proses checkout tidak pernah mencoba melakukannya, tetapi jika ada perubahan di masa mendatang yang keliru, PostgreSQL menolak penulisan tersebut alih-alih menyimpan stok negatif.

Buat migrasi dan terapkan (lihat [Migrasi](/data/drizzle#migrasi)):

```bash
$ npx drizzle-kit generate --name=shop
$ npx drizzle-kit migrate
```

#### Biarkan staf mengelola katalog

[`@nestjs/authorization`](/security/authorization) menyatakan izin sebagai **policy**, yaitu class yang method-nya menjawab "apakah pengguna ini boleh melakukan ini?". Daftarkan module-nya tepat setelah `AuthenticationModule`: keduanya mendaftarkan guard global, dan module otorisasi membutuhkan pengguna yang ditetapkan oleh autentikasi. Dengan feature module toko, root module-nya adalah:

```typescript
@@filename(src/app.module)
import { Module, StandardSchemaValidationPipe } from '@nestjs/common';
import { APP_GUARD, APP_PIPE } from '@nestjs/core';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { AuthenticationModule } from '@nestjs/authentication';
import { AuthorizationModule } from '@nestjs/authorization';
import { DrizzleModule } from '@nestjs/drizzle';
import { createObserveModule } from '@nestjs/observe';
import { ThrottlerGuard, ThrottlerModule, minutes, normalizeIp } from '@nestjs/throttler';
import { drizzle } from 'drizzle-orm/node-postgres';
import { accountEmail } from './auth/account-email.js';
import { AuthModule } from './auth/auth.module.js';
import { envSchema, type Env } from './config.js';
import { CartModule } from './cart/cart.module.js';
import { HealthModule } from './health/health.module.js';
import { OrdersModule } from './orders/orders.module.js';
import { ProductsModule } from './products/products.module.js';
import { UsersModule } from './users/users.module.js';

export const { ObserveModule, ObserveInstrument } = createObserveModule();

@Module({
  imports: [
    // First, so it shuts down last and still sends what the other modules did.
    ObserveModule.forRoot({
      // Empty until `npx @nestjs/observe link` writes the key pair into .env: the SDK then sends nothing.
      appKey: process.env.OBSERVE_APP_KEY ?? '',
      appSecret: process.env.OBSERVE_APP_SECRET ?? '',
      serviceId: 'shop-api',
    }),
    ConfigModule.forRoot({ isGlobal: true, validationSchema: envSchema }),
    DrizzleModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) => ({
        drizzle,
        connection: config.get('DATABASE_URL', { infer: true }),
      }),
    }),
    AuthenticationModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) => ({
        accessToken: {
          key: config.get('JWT_SECRET', { infer: true }),
          issuer: 'shop-api',
          audience: 'shop-api',
          ttl: '15m',
        },
        refreshToken: { ttl: '30d', absoluteTtl: '90d' },
      }),
    }),
    // After AuthenticationModule: its guard reads the user that authentication sets.
    AuthorizationModule.forRoot(),
    ThrottlerModule.forRoot([
      // Per IP address, on every route.
      { name: 'default', ttl: minutes(1), limit: 100 },
      // Per email and IP address, wherever the request body names an account.
      {
        name: 'account',
        ttl: minutes(15),
        limit: 5,
        skipIf: (context) => !accountEmail(context.switchToHttp().getRequest()),
        getTracker: (req) => `${accountEmail(req)}|${normalizeIp(req.ip)}`,
      },
    ]),
    UsersModule,
    AuthModule,
    ProductsModule,
    CartModule,
    OrdersModule,
    HealthModule,
  ],
  providers: [
    { provide: APP_PIPE, useClass: StandardSchemaValidationPipe },
    { provide: APP_GUARD, useClass: ThrottlerGuard },
  ],
})
export class AppModule {}
```

- **`ObserveModule` diletakkan pertama** di dalam `imports`, seperti pada [quick start SDK](/observability/sdk#mulai-cepat): module dihentikan dalam urutan terbalik, sehingga ia berhenti paling akhir dan mengirimkan apa yang direkam oleh module lainnya (lihat [Shutdown](/observability/sdk#shutdown)). `main.ts`, dari tutorial JWT, meneruskan `ObserveInstrument` ke Nest.
- **Pasangan key kosong sampai Anda menautkan proyek.** Tanpanya, SDK tidak mengirim apa pun, dan menyatakannya saat startup. `npx @nestjs/observe link` menulis `OBSERVE_APP_KEY` dan `OBSERVE_APP_SECRET` ke dalam `.env`, serta menambahkan `--env-file .env` ke skrip `start`, sehingga keduanya sudah ada di environment sebelum `AppModule` diimpor, saat SDK membacanya (lihat [Menautkan dari terminal](/observability/sdk#menautkan-dari-terminal)).

Guard otorisasi **menolak secara default**: sebuah route hanya berjalan jika mendeklarasikan siapa yang boleh memanggilnya, dengan `@Can()` untuk pemeriksaan policy, `@Can.Anyone()` untuk pemanggil mana pun yang diloloskan autentikasi, atau `@Public()`, yang dihitung sebagai `@Can.Anyone()`. Route yang deklarasinya terlupakan akan tertutup, bukan terbuka, dan module mencatat setiap route seperti itu saat startup. Route dari tutorial JWT di bawah `/auth` dan `/health` sudah `@Public()`. `GET /me` diperuntukkan bagi pengguna mana pun yang sudah masuk:

```typescript
@@filename(src/users/me.controller)
import { Controller, Get } from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { Can } from '@nestjs/authorization';
import type { User } from './user.js';

@Can.Anyone()
@Controller('me')
export class MeController {
  @Get()
  me(@CurrentUser() user: User) {
    return user;
  }
}
```

Policy katalog memiliki satu kemampuan: mengelola produk. Parameter pengguna menerima `null`, yaitu tamu, sehingga guard dapat memanggilnya pada route mana pun:

```typescript
@@filename(src/products/product.policy)
import { Policy } from '@nestjs/authorization';
import type { User } from '../users/user.js';

@Policy()
export class ProductPolicy {
  // `null` is a guest.
  manage(user: User | null) {
    return user?.role === 'staff';
  }
}
```

Schema request. Harga divalidasi sebagai bilangan bulat sen, sehingga `19.99` menghasilkan 400 alih-alih menimbulkan pertanyaan pembulatan:

```typescript
@@filename(src/products/products.schemas)
import { z } from 'zod';

const name = z.string().trim().min(1).max(200);
const description = z.string().max(5_000);
// In cents: 1999 is 19.99.
const price = z.number().int().positive().max(10_000_000);
const stock = z.number().int().min(0);

export const createProductSchema = z.object({ name, description: description.default(''), price, stock });
export type CreateProductDto = z.infer<typeof createProductSchema>;

export const updateProductSchema = z.object({ name, description, price, stock, active: z.boolean() }).partial();
export type UpdateProductDto = z.infer<typeof updateProductSchema>;

export const listProductsQuerySchema = z.object({
  q: z.string().trim().min(1).max(100).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  offset: z.coerce.number().int().min(0).default(0),
});
export type ListProductsQuery = z.infer<typeof listProductsQuerySchema>;
```

Seperti pada tutorial JWT, schema pembaruan tidak diturunkan dari schema pembuatan dengan `partial()`, karena hal itu akan mempertahankan nilai default `description` dan menghapus deskripsi pada setiap pembaruan.

```typescript
@@filename(src/products/products.service)
import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, asc, eq, ilike } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { products, type Product } from '../database/schema.js';
import type { CreateProductDto, ListProductsQuery, UpdateProductDto } from './products.schemas.js';

@Injectable()
export class ProductsService {
  constructor(@InjectDrizzle() private readonly db: NodePgDatabase) {}

  findAll({ q, limit, offset }: ListProductsQuery): Promise<Product[]> {
    return this.db
      .select()
      .from(products)
      .where(and(eq(products.active, true), q ? ilike(products.name, `%${escapeLike(q)}%`) : undefined))
      .orderBy(asc(products.name), asc(products.id))
      .limit(limit)
      .offset(offset);
  }

  async findOne(id: string): Promise<Product> {
    const [product] = await this.db
      .select()
      .from(products)
      .where(and(eq(products.id, id), eq(products.active, true)));
    return product ?? notFound();
  }

  async create(dto: CreateProductDto): Promise<Product> {
    const [product] = await this.db.insert(products).values(dto).returning();
    return product;
  }

  async update(id: string, dto: UpdateProductDto): Promise<Product> {
    const [product] = await this.db.update(products).set(dto).where(eq(products.id, id)).returning();
    return product ?? notFound();
  }
}

function notFound(): never {
  throw new NotFoundException('Product not found');
}

/** `%` and `_` in the search are literal characters, not wildcards. */
const escapeLike = (value: string) => value.replace(/[\\%_]/g, (char) => `\\${char}`);
```

Pencarian dilakukan melalui `ilike()` milik Drizzle, yang mengirimkan pola sebagai parameter, sehingga tidak dapat melakukan injeksi SQL. Meng-escape `%` dan `_` menjaga agar pencarian untuk `100%` tidak mencocokkan semuanya.

Route baca bersifat `@Public()`, dan route tulis memeriksa policy sebelum handler berjalan. Tamu menerima 401, yang meminta mereka untuk masuk, dan pelanggan yang sudah masuk menerima 403, yang menyatakan bahwa masuk tidak akan membantu:

```typescript
@@filename(src/products/products.controller)
import { Body, Controller, Get, Param, Patch, Post, Query } from '@nestjs/common';
import { Public } from '@nestjs/authentication';
import { Can } from '@nestjs/authorization';
import { ApiSecurity } from '@nestjs/swagger';
import { z } from 'zod';
import { ProductPolicy } from './product.policy.js';
import {
  createProductSchema,
  listProductsQuerySchema,
  updateProductSchema,
  type CreateProductDto,
  type ListProductsQuery,
  type UpdateProductDto,
} from './products.schemas.js';
import { ProductsService } from './products.service.js';

const productId = { schema: z.uuid() };

@Controller('products')
export class ProductsController {
  constructor(private readonly productsService: ProductsService) {}

  @Public()
  @ApiSecurity({})
  @Get()
  findAll(@Query({ schema: listProductsQuerySchema }) query: ListProductsQuery) {
    return this.productsService.findAll(query);
  }

  @Public()
  @ApiSecurity({})
  @Get(':id')
  findOne(@Param('id', productId) id: string) {
    return this.productsService.findOne(id);
  }

  @Can(ProductPolicy, 'manage')
  @Post()
  create(@Body({ schema: createProductSchema }) dto: CreateProductDto) {
    return this.productsService.create(dto);
  }

  @Can(ProductPolicy, 'manage')
  @Patch(':id')
  update(@Param('id', productId) id: string, @Body({ schema: updateProductSchema }) dto: UpdateProductDto) {
    return this.productsService.update(id, dto);
  }
}
```

`@Can()` diperiksa tipenya terhadap policy, sehingga kemampuan yang salah eja tidak akan terkompilasi. Daftarkan policy sebagai provider dari module-nya; module otorisasi akan menemukannya di sana:

```typescript
@@filename(src/products/products.module)
import { Module } from '@nestjs/common';
import { ProductPolicy } from './product.policy.js';
import { ProductsController } from './products.controller.js';
import { ProductsService } from './products.service.js';

@Module({
  controllers: [ProductsController],
  providers: [ProductsService, ProductPolicy],
})
export class ProductsModule {}
```

Pendaftaran membuat akun pelanggan. Promosikan anggota staf pertama di dalam database (setelah itu, layar admin buatan Anda sendiri dapat melakukannya):

```bash
$ docker exec shop-db psql -U postgres -d shop -c "UPDATE users SET role = 'staff' WHERE email = 'sam@example.com'"
```

#### Menyimpan keranjang

Satu baris keranjang berisi produk dan kuantitas. Mengatur kuantitas adalah sebuah upsert pada primary key tabel, sehingga request yang berulang meninggalkan keranjang yang sama:

```typescript
@@filename(src/cart/cart.schemas)
import { z } from 'zod';

export const setQuantitySchema = z.object({
  quantity: z.number().int().min(1).max(100),
});
export type SetQuantityDto = z.infer<typeof setQuantitySchema>;
```

Service membaca keranjang pada harga hari ini, dan mengatur sebuah baris dengan upsert tersebut:

```typescript
@@filename(src/cart/cart.service)
import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, asc, eq } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { cartItems, products } from '../database/schema.js';

export interface CartLine {
  productId: string;
  name: string;
  unitPrice: number;
  quantity: number;
  /** Whether checkout can take this line right now. */
  available: boolean;
}

export interface Cart {
  items: CartLine[];
  /** In cents, at today's prices. */
  total: number;
}

@Injectable()
export class CartService {
  constructor(@InjectDrizzle() private readonly db: NodePgDatabase) {}

  async get(userId: string): Promise<Cart> {
    const rows = await this.db
      .select({
        productId: cartItems.productId,
        name: products.name,
        unitPrice: products.price,
        quantity: cartItems.quantity,
        active: products.active,
        stock: products.stock,
      })
      .from(cartItems)
      .innerJoin(products, eq(products.id, cartItems.productId))
      .where(eq(cartItems.userId, userId))
      .orderBy(asc(products.name));
    const items = rows.map(({ active, stock, ...line }) => ({ ...line, available: active && stock >= line.quantity }));
    const total = items.reduce((sum, line) => sum + line.unitPrice * line.quantity, 0);
    return { items, total };
  }

  async setQuantity(userId: string, productId: string, quantity: number): Promise<Cart> {
    const [product] = await this.db
      .select({ id: products.id })
      .from(products)
      .where(and(eq(products.id, productId), eq(products.active, true)));
    if (!product) {
      throw new NotFoundException('Product not found');
    }
    // Stock isn't reserved here: checkout checks it, in the same statement that takes it.
    await this.db
      .insert(cartItems)
      .values({ userId, productId, quantity })
      .onConflictDoUpdate({ target: [cartItems.userId, cartItems.productId], set: { quantity } });
    return this.get(userId);
  }

  async remove(userId: string, productId: string): Promise<Cart> {
    await this.db.delete(cartItems).where(and(eq(cartItems.userId, userId), eq(cartItems.productId, productId)));
    return this.get(userId);
  }
}
```

Keranjang tidak mencadangkan stok. Mencadangkannya saat pelanggan menambahkan item akan membuat keranjang yang ditinggalkan menahan seluruh inventaris; keranjang menampilkan `available: false` untuk baris yang tidak dapat dibeli saat ini, dan checkout adalah tempat stok benar-benar diambil. Keranjang dihargai dengan harga hari ini, sedangkan pesanan dihargai dengan harga pada saat checkout.

Setiap pengguna yang sudah masuk memiliki keranjang, sehingga controller mendeklarasikan `@Can.Anyone()`, dan setiap query dibatasi pada pengguna dari token:

```typescript
@@filename(src/cart/cart.controller)
import { Body, Controller, Delete, Get, Param, Put } from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { Can } from '@nestjs/authorization';
import { z } from 'zod';
import { setQuantitySchema, type SetQuantityDto } from './cart.schemas.js';
import { CartService } from './cart.service.js';

const productId = { schema: z.uuid() };

// Every signed-in customer has a cart, and only sees their own.
@Can.Anyone()
@Controller('cart')
export class CartController {
  constructor(private readonly cartService: CartService) {}

  @Get()
  get(@CurrentUser('id') userId: string) {
    return this.cartService.get(userId);
  }

  @Put('items/:productId')
  setQuantity(
    @CurrentUser('id') userId: string,
    @Param('productId', productId) id: string,
    @Body({ schema: setQuantitySchema }) { quantity }: SetQuantityDto,
  ) {
    return this.cartService.setQuantity(userId, id, quantity);
  }

  @Delete('items/:productId')
  remove(@CurrentUser('id') userId: string, @Param('productId', productId) id: string) {
    return this.cartService.remove(userId, id);
  }
}
```

Module keranjang mendaftarkan controller dan service:

```typescript
@@filename(src/cart/cart.module)
import { Module } from '@nestjs/common';
import { CartController } from './cart.controller.js';
import { CartService } from './cart.service.js';

@Module({
  controllers: [CartController],
  providers: [CartService],
})
export class CartModule {}
```

#### Checkout tanpa menjual melebihi stok

Checkout adalah bagian yang paling sering bermasalah pada backend e-commerce. Versi yang tampak jelas membaca produk, memeriksa bahwa `stock` mencukupi, lalu menulis stok baru. Dua pelanggan yang melakukan checkout pada saat yang sama sama-sama membaca stok sebesar 1, keduanya lolos pemeriksaan, dan keduanya mendapatkan pesanan untuk unit terakhir tersebut. Pengujian di akhir tutorial ini menjalankan sepuluh pelanggan seperti itu terhadap PostgreSQL: versi tersebut menerima beberapa pesanan untuk satu unit itu di setiap pengujian.

Checkout di bawah ini mengambil semua yang dibutuhkannya dengan pernyataan bersyarat, di dalam satu transaksi:

```typescript
@@filename(src/orders/orders.service)
import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, asc, desc, eq, gte, sql } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { cartItems, orderItems, orders, products, type Order, type OrderItem } from '../database/schema.js';

export type OrderWithItems = Order & { items: Omit<OrderItem, 'orderId'>[] };

@Injectable()
export class OrdersService {
  constructor(@InjectDrizzle() private readonly db: NodePgDatabase) {}

  /** Turns the user's cart into an order, or throws without changing anything. */
  checkout(userId: string): Promise<OrderWithItems> {
    return this.db.transaction(async (tx) => {
      // Taking the cart is the first statement. A second checkout of the same
      // cart waits for this transaction, then finds it empty.
      const taken = await tx.delete(cartItems).where(eq(cartItems.userId, userId)).returning();
      if (taken.length === 0) {
        throw new ConflictException('Your cart is empty');
      }
      // Lock products in one order across all checkouts, so two of them never deadlock.
      taken.sort((a, b) => a.productId.localeCompare(b.productId));

      const items: Omit<OrderItem, 'orderId'>[] = [];
      for (const { productId, quantity } of taken) {
        // Checks and takes the stock in one statement: no read-then-write window.
        const [product] = await tx
          .update(products)
          .set({ stock: sql`${products.stock} - ${quantity}` })
          .where(and(eq(products.id, productId), eq(products.active, true), gte(products.stock, quantity)))
          .returning({ name: products.name, price: products.price });
        if (!product) {
          // Rolls back the whole transaction: the cart and the other products are untouched.
          throw new ConflictException(`Not enough stock for product ${productId}`);
        }
        items.push({ productId, name: product.name, unitPrice: product.price, quantity });
      }

      const total = items.reduce((sum, item) => sum + item.unitPrice * item.quantity, 0);
      const [order] = await tx.insert(orders).values({ userId, status: 'placed', total }).returning();
      await tx.insert(orderItems).values(items.map((item) => ({ ...item, orderId: order.id })));
      return { ...order, items };
    });
  }

  // findMine(), findOne(), cancel() and ship() follow in the next section.
}
```

- **Stok diperiksa dan diambil oleh satu `UPDATE`**, yang klausa `WHERE`-nya mensyaratkan stok yang cukup. PostgreSQL mengunci baris tersebut saat memperbaruinya, sehingga `UPDATE` dari checkout kedua menunggu transaksi pertama selesai, lalu melihat stok yang tersisa. Ketika tidak cukup, pernyataan tidak mengubah baris apa pun dan tidak mengembalikan apa pun, lalu checkout melempar error.
- **Melempar error akan membatalkan semuanya.** `transaction()` dari [Drizzle](/data/drizzle#transaksi-drizzle) melakukan rollback ketika callback-nya melempar error, sehingga checkout yang gagal pada produk ketiganya membiarkan stok dua produk pertama dan seluruh keranjang tetap seperti semula. Nest mengubah `ConflictException` menjadi 409.
- **Keranjang diambil terlebih dahulu, dengan `DELETE ... RETURNING`.** Hal inilah yang membuat checkout klik ganda menjadi aman: `DELETE` pada request kedua menunggu kunci transaksi pertama pada baris yang sama, dan begitu yang pertama melakukan commit, ia mendapati keranjang kosong dan menjawab 409. Satu klik, satu pesanan, tanpa idempotency key yang perlu dikelola.
- **Produk dikunci dalam urutan yang sama oleh setiap checkout.** Dua keranjang dengan dua produk yang sama, jika diambil dalam urutan berlawanan, masing-masing akan menahan satu baris dan menunggu baris lainnya, dan PostgreSQL akan membatalkan salah satunya sebagai deadlock. Mengurutkan berdasarkan ID produk menyingkirkan kemungkinan tersebut. `cancel()`, di bagian berikutnya, mengembalikan stok dalam urutan yang sama.
- **Harga berasal dari `RETURNING` milik `UPDATE`**, sehingga pesanan mencatat harga tepat pada saat stok diambil, bukan harga yang ditampilkan keranjang sebelumnya.
- **Setiap query melewati `tx`.** Query pada database yang diinjeksi sebagai gantinya akan berjalan pada koneksi lain dari pool, di luar transaksi.

#### Batalkan dan kirim pesanan

Sebuah pesanan berpindah dari `placed` menjadi `cancelled`, oleh pelanggannya, atau `shipped`, oleh staf. Keduanya adalah pembaruan bersyarat pada status saat ini, sehingga ketika seorang pelanggan membatalkan tepat saat anggota staf mengirim, tepat satu dari keduanya yang menang, dan yang lainnya mendapatkan 409. Pembatalan juga mengembalikan stok dalam transaksi yang sama. Sisa dari `OrdersService`:

```typescript
@@filename(src/orders/orders.service)
  findMine(userId: string): Promise<Order[]> {
    return this.db.select().from(orders).where(eq(orders.userId, userId)).orderBy(desc(orders.createdAt)).limit(100);
  }

  async findOne(userId: string, id: string): Promise<OrderWithItems> {
    const [order] = await this.db
      .select()
      .from(orders)
      .where(and(eq(orders.id, id), eq(orders.userId, userId)));
    if (!order) {
      throw new NotFoundException('Order not found');
    }
    return { ...order, items: await this.items(this.db, order.id) };
  }

  /** The owner cancels an order that hasn't shipped, and its stock goes back. */
  cancel(userId: string, id: string): Promise<Order> {
    return this.db.transaction(async (tx) => {
      // Conditional: of a cancel and a ship racing for the same order, one wins.
      const [order] = await tx
        .update(orders)
        .set({ status: 'cancelled' })
        .where(and(eq(orders.id, id), eq(orders.userId, userId), eq(orders.status, 'placed')))
        .returning();
      if (!order) {
        return this.refuse(tx, id, userId);
      }
      for (const { productId, quantity } of await this.items(tx, order.id)) {
        await tx
          .update(products)
          .set({ stock: sql`${products.stock} + ${quantity}` })
          .where(eq(products.id, productId));
      }
      return order;
    });
  }

  /** Staff mark a placed order as shipped. */
  async ship(id: string): Promise<Order> {
    const [order] = await this.db
      .update(orders)
      .set({ status: 'shipped' })
      .where(and(eq(orders.id, id), eq(orders.status, 'placed')))
      .returning();
    return order ?? this.refuse(this.db, id);
  }

  private items(db: Pick<NodePgDatabase, 'select'>, orderId: string) {
    return db
      .select({
        productId: orderItems.productId,
        name: orderItems.name,
        unitPrice: orderItems.unitPrice,
        quantity: orderItems.quantity,
      })
      .from(orderItems)
      .where(eq(orderItems.orderId, orderId))
      // The order a checkout locks products in, so a cancel never deadlocks with one.
      .orderBy(asc(orderItems.productId));
  }

  /** Why a conditional update changed nothing: 404 if the order isn't there (or isn't theirs), 409 otherwise. */
  private async refuse(db: Pick<NodePgDatabase, 'select'>, id: string, userId?: string): Promise<never> {
    const [order] = await db
      .select({ status: orders.status })
      .from(orders)
      .where(and(eq(orders.id, id), userId ? eq(orders.userId, userId) : undefined));
    if (!order) {
      throw new NotFoundException('Order not found');
    }
    throw new ConflictException(`Order is already ${order.status}`);
  }
}
```

Pesanan milik pelanggan lain adalah 404, sama seperti pesanan yang tidak ada. Pengiriman memerlukan kebijakan kedua:

```typescript
@@filename(src/orders/order.policy)
import { Policy } from '@nestjs/authorization';
import type { User } from '../users/user.js';

@Policy()
export class OrderPolicy {
  ship(user: User | null) {
    return user?.role === 'staff';
  }
}
```

Controller memeriksa kebijakan tersebut pada route pengiriman. Route lainnya ditujukan untuk pelanggan mana pun yang sudah masuk, dengan query yang dibatasi pada mereka:

```typescript
@@filename(src/orders/orders.controller)
import { Controller, Get, HttpCode, Param, Post } from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { Can } from '@nestjs/authorization';
import { z } from 'zod';
import { OrderPolicy } from './order.policy.js';
import { OrdersService } from './orders.service.js';

const orderId = { schema: z.uuid() };

@Controller('orders')
export class OrdersController {
  constructor(private readonly ordersService: OrdersService) {}

  // Checkout: the cart becomes an order.
  @Can.Anyone()
  @Post()
  checkout(@CurrentUser('id') userId: string) {
    return this.ordersService.checkout(userId);
  }

  @Can.Anyone()
  @Get()
  findMine(@CurrentUser('id') userId: string) {
    return this.ordersService.findMine(userId);
  }

  @Can.Anyone()
  @Get(':id')
  findOne(@CurrentUser('id') userId: string, @Param('id', orderId) id: string) {
    return this.ordersService.findOne(userId, id);
  }

  @Can.Anyone()
  @Post(':id/cancel')
  @HttpCode(200)
  cancel(@CurrentUser('id') userId: string, @Param('id', orderId) id: string) {
    return this.ordersService.cancel(userId, id);
  }

  @Can(OrderPolicy, 'ship')
  @Post(':id/ship')
  @HttpCode(200)
  ship(@Param('id', orderId) id: string) {
    return this.ordersService.ship(id);
  }
}
```

`POST /orders` membuat pesanan dan menjawab 201. Pembatalan dan pengiriman mengubah pesanan yang sudah ada, sehingga keduanya menjawab 200.

```typescript
@@filename(src/orders/orders.module)
import { Module } from '@nestjs/common';
import { OrderPolicy } from './order.policy.js';
import { OrdersController } from './orders.controller.js';
import { OrdersService } from './orders.service.js';

@Module({
  controllers: [OrdersController],
  providers: [OrdersService, OrderPolicy],
})
export class OrdersModule {}
```

#### Coba sekarang

Mulai aplikasi:

```bash
$ npm run start:dev
```

Daftarkan seorang pelanggan dan seorang anggota staf, lalu promosikan anggota staf seperti yang ditunjukkan di atas. Token mereka tetap berfungsi setelah promosi, karena peran dibaca pada setiap request (token dan body response dipersingkat di sini dan di bawah):

```bash
$ curl localhost:3000/auth/sign-up --json '{"email":"ada@example.com","password":"correct horse battery"}'
{"accessToken":"eyJhbGciOiJIUzI1NiIs...","refreshToken":"...","expiresIn":900}
$ ADA="Authorization: Bearer eyJhbGciOiJIUzI1NiIs..."
$ SAM="Authorization: Bearer eyJhbGciOiJIUzI1NiIs..."
```

Hanya staf yang menambahkan produk:

```bash
$ curl localhost:3000/products -H "$ADA" --json '{"name":"Mechanical keyboard","price":12900,"stock":5}'
{"message":"Forbidden","statusCode":403}
$ curl localhost:3000/products -H "$SAM" --json '{"name":"Mechanical keyboard","description":"Hot-swappable switches","price":12900,"stock":5}'
{"id":"afffc03b-9142-4761-be96-84e6da07f8d4","name":"Mechanical keyboard","description":"Hot-swappable switches","price":12900,"stock":5,"active":true,"createdAt":"2026-11-19T20:04:12.673Z"}
$ curl localhost:3000/products -H "$SAM" --json '{"name":"Wrist rest","price":19.99,"stock":1}'
{"message":["price: Invalid input: expected int, received number"],"error":"Bad Request","statusCode":400}
```

Isi keranjang dan lakukan checkout (dengan sandaran pergelangan tangan yang ditambahkan dengan cara yang sama, seharga 1999 sen):

```bash
$ curl -X PUT localhost:3000/cart/items/afffc03b-9142-4761-be96-84e6da07f8d4 -H "$ADA" --json '{"quantity":2}'
{"items":[{"productId":"afffc03b-9142-4761-be96-84e6da07f8d4","name":"Mechanical keyboard","unitPrice":12900,"quantity":2,"available":true}],"total":25800}
$ curl -X POST localhost:3000/orders -H "$ADA"
{"id":"02ebc117-957f-4566-a2bb-e343afb01854","userId":"ed17ba4e-4d43-4aa4-9116-c6eda67ec2a7","status":"placed","total":27799,"createdAt":"2026-11-19T20:04:25.979Z","items":[{"productId":"afffc03b-...","name":"Mechanical keyboard","unitPrice":12900,"quantity":2},{"productId":"dc51c8f1-...","name":"Wrist rest","unitPrice":1999,"quantity":1}]}
$ curl -X POST localhost:3000/orders -H "$ADA"
{"message":"Your cart is empty","error":"Conflict","statusCode":409}
```

Tersisa tiga keyboard. Keranjang yang meminta empat tidak dapat di-checkout, dan tetap mempertahankan barisnya:

```bash
$ curl -X PUT localhost:3000/cart/items/afffc03b-9142-4761-be96-84e6da07f8d4 -H "$ADA" --json '{"quantity":4}'
$ curl -X POST localhost:3000/orders -H "$ADA"
{"message":"Not enough stock for product afffc03b-9142-4761-be96-84e6da07f8d4","error":"Conflict","statusCode":409}
$ curl localhost:3000/cart -H "$ADA"
{"items":[{"productId":"afffc03b-9142-4761-be96-84e6da07f8d4","name":"Mechanical keyboard","unitPrice":12900,"quantity":4,"available":false}],"total":51600}
```

Staf menaikkan harga. Pesanan tetap menyimpan harga saat pesanan dibuat. Membatalkannya mengembalikan stoknya, dan pesanan hanya dapat dibatalkan sekali:

```bash
$ curl -X PATCH localhost:3000/products/afffc03b-9142-4761-be96-84e6da07f8d4 -H "$SAM" --json '{"price":14900}'
$ curl localhost:3000/orders/02ebc117-957f-4566-a2bb-e343afb01854 -H "$ADA"
{"id":"02ebc117-...","status":"placed","total":27799,...,"items":[{"productId":"afffc03b-...","name":"Mechanical keyboard","unitPrice":12900,"quantity":2},...]}
$ curl -X POST localhost:3000/orders/02ebc117-957f-4566-a2bb-e343afb01854/cancel -H "$ADA"
{"id":"02ebc117-957f-4566-a2bb-e343afb01854","userId":"ed17ba4e-4d43-4aa4-9116-c6eda67ec2a7","status":"cancelled","total":27799,"createdAt":"2026-11-19T20:04:25.979Z"}
$ curl -X POST localhost:3000/orders/02ebc117-957f-4566-a2bb-e343afb01854/cancel -H "$ADA"
{"message":"Order is already cancelled","error":"Conflict","statusCode":409}
```

Pelanggan tidak dapat mengirim pesanan (403), staf tidak dapat mengirim pesanan yang sudah dibatalkan (409), dan pelanggan lain mendapatkan 404 untuk pesanan tersebut.

#### Uji

Jaminan yang penting di sini adalah tentang konkurensi, dan basis data in-process seperti PGlite memiliki satu koneksi, di mana request tidak pernah benar-benar beradu (race). Jadi pengujian ini dijalankan terhadap server PostgreSQL sungguhan, melalui connection pool, dengan `app.inject()` mengirimkan request yang berjalan bersamaan. Buat basis data terpisah untuk pengujian tersebut, karena pengujian akan mengosongkan (truncate) tabel:

```typescript
@@filename(test/checkout.e2e-spec)
import { fileURLToPath } from 'node:url';
import { PasswordHasher } from '@nestjs/authentication';
import { getDrizzleToken } from '@nestjs/drizzle';
import { NodeAdapter, type NestNodeApplication } from '@nestjs/platform-node';
import { Test } from '@nestjs/testing';
import { eq, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { Pool } from 'pg';
import { AppModule } from '../src/app.module.js';
import { products, users } from '../src/database/schema.js';
import type { Role } from '../src/users/user.js';

// A real PostgreSQL with a pool, so concurrent checkouts really race.
const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)('Shop API (e2e)', () => {
  const db = drizzle({ client: new Pool({ connectionString: url, max: 20 }) });
  let app: NestNodeApplication;

  beforeAll(async () => {
    await migrate(db, { migrationsFolder: fileURLToPath(new URL('../drizzle', import.meta.url)) });
    await db.execute(sql`TRUNCATE users, products, refresh_tokens CASCADE`);
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(getDrizzleToken())
      .useValue(db)
      // scrypt at the default cost takes 128 MiB and a few hundred ms per hash.
      .overrideProvider(PasswordHasher)
      .useValue(new PasswordHasher({ logN: 10 }))
      .compile();
    app = moduleRef.createNestApplication<NestNodeApplication>(new NodeAdapter());
    await app.init();
  });

  afterAll(() => app.close()); // closes the pool too

  let clients = 0;

  /** Signs a user up, and returns the headers that authenticate as them. */
  async function signUp(email: string, role: Role = 'customer') {
    const res = await app.inject({
      method: 'POST',
      url: '/auth/sign-up',
      payload: { email, password: 'correct horse battery' },
      // Each user signs up from an address of their own, as they would in
      // production: sign-up is rate-limited per IP address.
      remoteAddress: `10.0.0.${++clients}`,
    });
    await db.update(users).set({ role }).where(eq(users.email, email));
    return { authorization: `Bearer ${res.json<{ accessToken: string }>().accessToken}` };
  }

  async function createProduct(stock: number) {
    const res = await app.inject({
      method: 'POST',
      url: '/products',
      headers: await signUp(`staff-${crypto.randomUUID()}@example.com`, 'staff'),
      payload: { name: 'Limited edition keycaps', price: 9900, stock },
    });
    expect(res.statusCode).toBe(201);
    return res.json<{ id: string }>().id;
  }

  it('lets only staff edit the catalog', async () => {
    const payload = { name: 'Desk mat', price: 2500, stock: 10 };
    const customer = await signUp('customer@example.com');
    expect((await app.inject({ method: 'POST', url: '/products', payload })).statusCode).toBe(401);
    expect((await app.inject({ method: 'POST', url: '/products', headers: customer, payload })).statusCode).toBe(403);
  });

  it('sells the last unit exactly once', async () => {
    const productId = await createProduct(1);
    const buyers = await Promise.all(Array.from({ length: 10 }, (_, i) => signUp(`buyer${i}@example.com`)));
    for (const headers of buyers) {
      await app.inject({ method: 'PUT', url: `/cart/items/${productId}`, headers, payload: { quantity: 1 } });
    }

    const results = await Promise.all(buyers.map((headers) => app.inject({ method: 'POST', url: '/orders', headers })));

    expect(results.map((res) => res.statusCode).sort()).toEqual([201, ...Array(9).fill(409)]);
    const [{ stock }] = await db.select({ stock: products.stock }).from(products).where(eq(products.id, productId));
    expect(stock).toBe(0);
  });

  it('places one order when the same cart is checked out twice at once', async () => {
    const productId = await createProduct(10);
    const headers = await signUp('double-click@example.com');
    await app.inject({ method: 'PUT', url: `/cart/items/${productId}`, headers, payload: { quantity: 2 } });

    const results = await Promise.all([1, 2].map(() => app.inject({ method: 'POST', url: '/orders', headers })));

    expect(results.map((res) => res.statusCode).sort()).toEqual([201, 409]);
    const orders = await app.inject({ method: 'GET', url: '/orders', headers });
    expect(orders.json()).toHaveLength(1);
  });

  it('puts the stock back when an order is cancelled', async () => {
    const productId = await createProduct(3);
    const headers = await signUp('cancel@example.com');
    await app.inject({ method: 'PUT', url: `/cart/items/${productId}`, headers, payload: { quantity: 3 } });
    const order = (await app.inject({ method: 'POST', url: '/orders', headers })).json<{ id: string }>();

    const cancelled = await app.inject({ method: 'POST', url: `/orders/${order.id}/cancel`, headers });
    expect(cancelled.json()).toMatchObject({ status: 'cancelled' });
    const product = await app.inject({ method: 'GET', url: `/products/${productId}` });
    expect(product.json()).toMatchObject({ stock: 3 });
    expect((await app.inject({ method: 'POST', url: `/orders/${order.id}/cancel`, headers })).statusCode).toBe(409);
  });
});
```

Buat basis data pengujian sekali, lalu jalankan rangkaian pengujian:

```bash
$ docker exec shop-db psql -U postgres -c "CREATE DATABASE shop_test"
$ TEST_DATABASE_URL=postgres://postgres:shop@localhost:5432/shop_test npm run test:e2e

 Test Files  1 passed (1)
      Tests  4 passed (4)
```

Ganti `UPDATE` stok di dalam `checkout()` dengan operasi baca, pemeriksaan di JavaScript, dan operasi tulis, maka "sells the last unit exactly once" akan gagal: beberapa dari sepuluh pelanggan mendapatkan pesanan.

[Pengujian penyimpanan refresh-token](/tutorials/rest-api-jwt-authentication#uji-aplikasi) dari tutorial JWT berlaku di sini tanpa perubahan. Kedua berkas pengujian mengosongkan tabel di basis data yang sama, jadi jalankan secara berurutan dengan `npm run test:e2e -- --no-file-parallelism`.

#### Daftar periksa produksi

Semua hal dalam [daftar periksa](/tutorials/rest-api-jwt-authentication#daftar-periksa-production) tutorial JWT berlaku. Khusus untuk toko ini:

- **Sesuaikan ukuran connection pool untuk checkout.** Setiap checkout menahan koneksi selama durasi transaksinya, dan checkout untuk produk populer mengantre pada row lock-nya. Jaga agar transaksi tetap singkat: tidak ada apa pun di dalam `checkout()` yang menunggu selain basis data, dan harus tetap seperti itu. Panggil penyedia pembayaran sebelum atau sesudah transaksi, jangan pernah di dalamnya.
- **Terima pembayaran dengan idempotency key.** Sebuah checkout aman untuk dicoba ulang karena keranjang sudah kosong setelah percobaan pertama. Pembayaran tidak demikian: penagihan yang dicoba ulang akan menagih dua kali. API penyedia menerima sebuah key; kirimkan id pesanan. Untuk membuat endpoint pembayaran Anda sendiri aman untuk dicoba ulang, lihat [Idempotency keys](/reliability/idempotency).
- **Jangan pernah mempercayai harga dari klien.** Harga pesanan berasal dari tabel `products` pada saat checkout. Klien yang mengirimkan harga atau total secara rancangan akan diabaikan di sini; pertahankan hal tersebut saat Anda menambahkan diskon.
- **Tetap nonaktifkan produk alih-alih menghapusnya.** Item pesanan merujuk ke produk tersebut.
- **Berikan produksi pasangan kunci Observe-nya sendiri**, dari halaman **API Keys** proyek, sebagai `OBSERVE_APP_KEY` dan `OBSERVE_APP_SECRET` di lingkungan platform: `start:prod` tidak memuat `.env`. Lalu pantau checkout: penantian lock pada produk populer muncul sebagai checkout yang lambat, bukan sebagai error. [NestJS Observe](/observability/overview) mencatat setiap request beserta trace dari span-nya, termasuk pernyataan SQL, dan latensi p95 per route, sehingga checkout yang melambat saat obral terlihat sebelum pelanggan mengeluh.
- **Berikan akun staf faktor kedua.** Token staf dapat menulis ulang harga katalog. Lihat [Tambahkan autentikasi dua faktor](/security/authentication#tambahkan-autentikasi-dua-faktor), dan wajibkan pada route staf dengan `@Authenticate()`.

#### Selanjutnya

- Terima pembayaran, dan tandai pesanan sebagai lunas dari webhook penyedia: [Terima pembayaran dengan webhook](/tutorials/payments-webhooks).
- Kirim konfirmasi pesanan, di luar request: [Mail](/application/mail) dan [Queues](/application/queues). Untuk mengirim event hanya setelah transaksi pesanan di-commit, gunakan [transactional outbox](/reliability/outbox).
- Biarkan pelanggan melihat izin per pesanan, atau berikan staf peran yang lebih terperinci: [Authorization](/security/authorization).
- Lihat checkout yang lambat dan penantian lock di produksi, request demi request: [Observability](/observability/overview).
