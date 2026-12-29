### Otorisasi

`@nestjs/authorization` menyatakan izin sebagai **policy**: class yang method-nya menjawab "apakah pengguna ini boleh melakukan hal ini?". Sebuah policy adalah provider biasa, sehingga dapat meng-inject service, dan setiap pemeriksaan diperiksa tipenya (type-checked) terhadap method policy yang dipanggilnya. Policy bekerja pada bentuk data apa pun, termasuk plain object yang dikembalikan oleh Prisma, Drizzle, dan Kysely.

> info **Petunjuk** Untuk melihat policy dalam aplikasi lengkap, ikuti [Bangun backend e-commerce di Node.js](/tutorials/ecommerce-backend), di mana hanya staf yang dapat mengedit katalog, atau [Bangun API manajemen proyek di Node.js](/tutorials/project-management-api), di mana izin diperiksa per record.

Dalam tutorial ini, Anda akan menambahkan izin ke API toko daring untuk makanan dan perlengkapan kucing:

- Tamu dan pelanggan dapat menelusuri produk yang telah dipublikasikan. Staf juga dapat melihat draf, dan hanya staf yang dapat mengedit katalog.
- Pelanggan hanya dapat melihat pesanan mereka sendiri. Staf dapat melihat semua pesanan.
- Hanya staf yang dapat mengembalikan dana (refund) pesanan, hanya untuk pesanan yang sudah dibayar, dan hanya hingga batas yang ditetapkan bagian keuangan untuk tiap orang. Tidak seorang pun dapat mengembalikan dana pesanan yang sudah dikirim.
- Admin mengelola katalog tanpa batasan.

Seiring berjalannya tutorial, Anda akan melihat di mana setiap jenis pemeriksaan seharusnya diletakkan (di route atau di service), kapan penolakan menghasilkan 401 dan kapan 403, serta cara menguji policy.

#### Prasyarat

Tutorial ini melanjutkan tutorial [Autentikasi](/security/authentication): toko tersebut memproses proses masuk pengguna dengan `@nestjs/authentication`, dan halaman ini menentukan apa saja yang boleh mereka lakukan. Pasang package berikut:

```bash
$ npm i --save @nestjs/authorization
```

Jika Anda memulai dari awal, file di bawah ini adalah kode sign-in yang digunakan oleh halaman ini: aplikasi dari tutorial Autentikasi setelah [menerbitkan token ke aplikasi seluler](/security/authentication#menerbitkan-token-ke-aplikasi-mobile), diringkas menjadi proses masuk aplikasi seluler, yaitu kata sandi untuk sebuah bearer token. Objek user-nya berupa plain object yang sama, seperti yang akan dikembalikan oleh ORM Anda:

```typescript
@@filename(src/users/user)
export type Role = 'customer' | 'staff' | 'admin';

export interface User {
  id: string;
  email: string;
  /** Whether the owner proved the address to us, e.g. by using a magic link. */
  emailVerified: boolean;
  roles: Role[];
}
```

Empat akun demo menggantikan tabel users: dua pelanggan (Alice dan Bob), seorang anggota staf (Sam), dan Ada, yang merupakan staf sekaligus admin. ID mereka bersifat tetap, sehingga pesanan demo dan pengujian dapat merujuk kepadanya:

```typescript
@@filename(src/users/demo-users)
import type { User } from './user.js';

/**
 * The demo accounts. They all sign in with the password "catnip4all", and the
 * seeded orders refer to their ids.
 */
export const alice: User = {
  id: '1f794c55-472e-42b9-8913-4114964ed6fb',
  email: 'alice@example.com',
  emailVerified: true,
  roles: ['customer'],
};

export const bob: User = {
  id: 'fc27b5c1-62b5-494e-9924-28a66d387fd1',
  email: 'bob@example.com',
  emailVerified: true,
  roles: ['customer'],
};

export const sam: User = {
  id: '208a223b-3503-4255-83e7-22d290e331c3',
  email: 'sam@example.com',
  emailVerified: true,
  roles: ['staff'],
};

export const ada: User = {
  id: 'ae34ca97-f82b-49ab-b332-8808f3b0e240',
  email: 'ada@example.com',
  emailVerified: true,
  roles: ['staff', 'admin'],
};

export const demoUsers = [alice, bob, sam, ada];
```

`UsersRepository` berasal dari tutorial Autentikasi, dengan dua method yang dibutuhkan halaman ini. Repository ini mengisi akun demo saat startup, dan hanya objek `User` yang keluar darinya: hash kata sandi tetap berada di dalam.

```typescript
@@filename(src/users/users.repository)
import { Injectable, type OnModuleInit } from '@nestjs/common';
import { PasswordHasher } from '@nestjs/authentication';
import { demoUsers } from './demo-users.js';
import type { User } from './user.js';

interface UserRow extends User {
  passwordHash: string | null;
}

/**
 * In-memory stand-in for your data layer (Prisma, Drizzle, TypeORM, ...).
 * Only `User` objects leave this class: password hashes stay inside.
 */
@Injectable()
export class UsersRepository implements OnModuleInit {
  private readonly rows = new Map<string, UserRow>();

  constructor(private readonly passwordHasher: PasswordHasher) {}

  async onModuleInit() {
    // Seeds the demo accounts, all with the password "catnip4all".
    const passwordHash = await this.passwordHasher.hash('catnip4all');
    for (const user of demoUsers) {
      this.rows.set(user.id, { ...user, passwordHash });
    }
  }

  async findById(id: string): Promise<User | null> {
    const row = this.rows.get(id);
    return row ? toUser(row) : null;
  }

  /** For password sign-in only. */
  async findCredentials(email: string): Promise<{ user: User; passwordHash: string | null } | null> {
    const row = this.findRow(email);
    return row ? { user: toUser(row), passwordHash: row.passwordHash } : null;
  }

  private findRow(email: string) {
    const normalized = normalize(email);
    return [...this.rows.values()].find((row) => row.email === normalized);
  }
}

const normalize = (email: string) => email.trim().toLowerCase();
const toUser = ({ id, email, emailVerified, roles }: UserRow): User => ({ id, email, emailVerified, roles: [...roles] });
```

```typescript
@@filename(src/users/users.module)
import { Module } from '@nestjs/common';
import { UsersRepository } from './users.repository.js';

@Module({
  providers: [UsersRepository],
  exports: [UsersRepository],
})
export class UsersModule {}
```

Token yang digunakan adalah token yang diterbitkan tutorial Autentikasi ke aplikasi selulernya: access token JWT berumur pendek, yang dideskripsikan sekali oleh opsi `accessToken` yang diteruskan root module ke `AuthenticationModule` di bawah ini. Secret penandatanganannya adalah `JWT_SECRET` dari file `.env` tutorial Autentikasi, minimal 32 byte:

```bash
# Generate with: openssl rand -base64 32
JWT_SECRET=
```

> info **Petunjuk** Tutorial ini membaca `process.env` secara langsung agar tetap ringkas. Dalam aplikasi sebenarnya, muat environment melalui [`@nestjs/config`](/application/configuration) dengan schema validasi, sehingga secret yang hilang menghentikan aplikasi saat startup, lalu baca dari `ConfigService`.

`JwtAuth` memverifikasi bearer token dengan opsi `accessToken`, dan memuat pengguna dari token tersebut. Class ini mendaftarkan dirinya ke `AuthenticationRegistry` dari constructor-nya, sehingga guard mengetahuinya:

```typescript
@@filename(src/auth/jwt-auth.provider)
import { Injectable } from '@nestjs/common';
import { AuthenticationRegistry, JwtBearerProvider, type JwtClaims } from '@nestjs/authentication';
import type { User } from '../users/user.js';
import { UsersRepository } from '../users/users.repository.js';

@Injectable()
export class JwtAuth extends JwtBearerProvider<User> {
  constructor(
    private readonly usersRepository: UsersRepository,
    registry: AuthenticationRegistry,
  ) {
    // The key, issuer and audience come from the `accessToken` options.
    super({ realm: 'store' });
    // Adds this provider to the chain the guard runs for every request.
    registry.registerProvider(this);
  }

  // Called after the signature and claims checked out.
  // Returning null (the user was deleted) rejects the token.
  validate({ sub }: JwtClaims) {
    return sub ? this.usersRepository.findById(sub) : null;
  }
}
```

`CredentialsService` memeriksa kata sandi terhadap hash yang tersimpan menggunakan `PasswordHasher` dari package tersebut, dan mengembalikan `null` baik untuk email yang tidak dikenal maupun kata sandi yang salah, dalam waktu yang sama:

```typescript
@@filename(src/auth/credentials.service)
import { Injectable } from '@nestjs/common';
import { PasswordHasher } from '@nestjs/authentication';
import type { User } from '../users/user.js';
import { UsersRepository } from '../users/users.repository.js';

@Injectable()
export class CredentialsService {
  constructor(
    private readonly usersRepository: UsersRepository,
    private readonly passwordHasher: PasswordHasher,
  ) {}

  /** The user, or `null` when the email or the password is wrong. */
  async verify(email: string, password: string): Promise<User | null> {
    const found = await this.usersRepository.findCredentials(email);
    // With no account (or no password), verify() checks a dummy hash, so the
    // response time does not reveal which emails are registered.
    const valid = await this.passwordHasher.verify(password, found?.passwordHash);
    if (!valid || !found?.passwordHash) {
      return null;
    }
    return found.user;
  }
}
```

`TokensController` menukar email dan kata sandi dengan token. Request body-nya divalidasi dengan apa pun yang sudah digunakan aplikasi Anda. Setiap DTO di halaman ini ditampilkan dua kali, sebagai class dengan decorator dan sebagai schema Zod, jadi pilih gaya yang Anda gunakan dan lewati bagian lainnya:

```typescript
@@filename(src/auth/auth.dto)
import { IsEmail, IsString } from 'class-validator';

export class SignInDto {
  @IsEmail()
  email: string;

  @IsString()
  password: string;
}
```

```typescript
@@filename(src/auth/auth.schemas)
import { z } from 'zod';

export const signInSchema = z.object({
  email: z.email(),
  password: z.string(),
});
export type SignInDto = z.infer<typeof signInSchema>;
```

`TokenService.issue()` menandatangani access token dengan opsi `accessToken` yang sama, lalu mengembalikannya bersama sebuah refresh token:

```typescript
@@filename(src/auth/tokens.controller)
import { Body, Controller, HttpCode, Post, UnauthorizedException } from '@nestjs/common';
import { Public, TokenService } from '@nestjs/authentication';
import { SignInDto } from './auth.dto.js';
import { CredentialsService } from './credentials.service.js';

@Public()
@Controller('auth/token')
export class TokensController {
  constructor(
    private readonly credentialsService: CredentialsService,
    private readonly tokenService: TokenService,
  ) {}

  @Post()
  @HttpCode(200)
  async issue(@Body() body: SignInDto) {
    const user = await this.credentialsService.verify(body.email, body.password);
    if (!user) {
      throw new UnauthorizedException('Invalid email or password');
    }
    return this.tokenService.issue(user.id, {
      method: 'password',
      // `amr` goes into this access token and into every refreshed one.
      claims: { amr: ['pwd'] },
    });
  }
}
```

Dengan schema Zod, parameter body mendeklarasikan schema-nya alih-alih sebuah class:

```typescript
@@filename(src/auth/tokens.controller)
import { signInSchema, type SignInDto } from './auth.schemas.js';
// ...
@Post()
@HttpCode(200)
async issue(@Body({ schema: signInSchema }) body: SignInDto) {
  // ...
}
```

> info **Petunjuk** DTO hanya diberlakukan oleh validation pipe: ikat `ValidationPipe` secara global, sebagai provider `APP_PIPE` di `AppModule` atau dengan `useGlobalPipes()` di `main.ts`. Dengan schema Zod, ikat `StandardSchemaValidationPipe` dengan cara yang sama sebagai gantinya. Aplikasi hanya menggunakan salah satunya. Halaman [validasi](/application/validation) memuat opsi untuk masing-masing.

```typescript
@@filename(src/auth/auth.module)
import { Module } from '@nestjs/common';
import { UsersModule } from '../users/users.module.js';
import { CredentialsService } from './credentials.service.js';
import { JwtAuth } from './jwt-auth.provider.js';
import { TokensController } from './tokens.controller.js';

@Module({
  imports: [UsersModule],
  controllers: [TokensController],
  providers: [JwtAuth, CredentialsService],
})
export class AuthModule {}
```

Autentikasi menempatkan `User` yang telah masuk ke `request.user`, dan `@CurrentUser()` meng-inject-nya ke dalam handler. Hanya itu yang dibutuhkan otorisasi darinya.

#### Daftarkan module otorisasi

Impor `AuthorizationModule` di samping `AuthenticationModule` pada root module. `AuthenticationModule` didaftarkan seperti pada tutorial Autentikasi, dengan opsi `accessToken`; `JwtAuth` adalah provider dari `AuthModule`:

```typescript
@@filename(src/app.module)
import { Module } from '@nestjs/common';
import { AuthenticationModule } from '@nestjs/authentication';
import { AuthorizationModule } from '@nestjs/authorization';
import { AuthModule } from './auth/auth.module.js';

@Module({
  imports: [
    // Authentication first: its guard sets request.user, which authorization reads.
    AuthenticationModule.forRootAsync({
      useFactory: () => ({
        accessToken: {
          key: process.env.JWT_SECRET!,
          issuer: 'https://api.example.com',
          audience: 'mobile-app',
          ttl: '15m',
        },
      }),
    }),
    AuthorizationModule.forRoot(),
    AuthModule,
  ],
})
export class AppModule {}
```

`forRoot()` mendaftarkan module ini secara global. Ia melakukan tiga hal:

- Menyediakan `AuthorizationService`, yang Anda inject di mana pun kode memeriksa sebuah izin.
- Mendaftarkan `AuthorizationGuard` sebagai global guard. Guard ini memberlakukan decorator `@Can()` yang akan Anda tambahkan di langkah berikutnya, dan **menolak secara default**: sebuah handler hanya berjalan jika mendeklarasikan pemeriksaan, dengan `@Can()`, dengan `@Can.Anyone()`, atau dengan `@Public()` dari `@nestjs/authentication`, yang dianggap sama dengan `@Can.Anyone()`. `POST /auth/token` diberi `@Public()`, sehingga tetap berfungsi.
- Mengubah penolakan yang dilaporkan oleh service menjadi 401 atau 403, seperti yang dijelaskan di [Bedakan tamu dari pengguna yang dilarang, dan ekspos izin](/security/authorization#bedakan-tamu-dari-pengguna-yang-dilarang-dan-ekspos-izin).

Oleh karena itu, route yang `@Can()`-nya terlupa akan tertutup, bukan terbuka. Saat startup, module mencatat setiap handler yang akan ditolaknya dengan cara ini, sehingga daftar tersebut menjadi titik awal migrasi. Bagian [referensi](/security/authorization#apa-yang-dideklarasikan-sebuah-route) memuat aturan lengkapnya.

Kedua package mendaftarkan global guard, dan **urutan impornya penting**. Nest menjalankan global guard sesuai urutan pemindaian module, sehingga `AuthenticationModule` harus berada di urutan pertama. Jika urutannya terbalik, guard otorisasi akan berjalan sebelum apa pun mengisi `request.user`, sehingga setiap pemeriksaan `@Can()` akan melihat tamu, dan anggota staf yang sudah masuk akan mendapatkan 401 pada route khusus staf. `AuthorizationModule` memeriksa urutannya saat startup: ia mengenali `AuthenticationGuard` dari penanda yang dibawa guard tersebut, dan ketika guard itu berada di urutan kedua, aplikasi menolak untuk dijalankan dengan pesan error yang menyebutkan kedua guard dan cara memperbaikinya.

> warning **Peringatan** Guard autentikasi lain, seperti subclass dari `AuthGuard()` milik Passport, tidak membawa penanda tersebut, sehingga pemeriksaan hanya dapat mengandalkan nama class-nya. Jika urutannya salah, sebuah error akan dicatat, aplikasi tetap berjalan, dan setiap pemeriksaan `@Can()` memperlakukan pengguna yang sudah masuk sebagai tamu. Daftarkan guard semacam itu dengan `APP_GUARD`, bukan dengan `app.useGlobalGuards()`: Nest menjalankan guard yang ditambahkan dengan cara itu setelah setiap `APP_GUARD`, sehingga guard tersebut selalu berjalan setelah guard otorisasi, dan pemeriksaan tidak dapat melihatnya.

> info **Petunjuk** Guard membaca pengguna dari `request.user`, serta dari tempat yang setara untuk WebSocket, microservice, dan GraphQL. Dengan `@nestjs/authentication`, pada WebSocket atau socket `graphql-ws`, yang digunakan adalah pengguna dari setiap pesan atau operasi, bukan socket-nya, seperti yang dijelaskan di [referensi](/security/authorization#referensi). Jika autentikasi Anda menyimpan pengguna di tempat lain, teruskan fungsi `getUser` ke `forRoot()`, atau kembalikan satu fungsi dari factory `forRootAsync()` saat membutuhkan provider. Jika Anda melakukan autentikasi dengan `@UseGuards()` alih-alih global guard, teruskan `globalGuard: false` dan cantumkan `AuthorizationGuard` setelah guard autentikasi Anda.

#### Menulis policy untuk produk

Produk juga berupa objek biasa, diidentifikasi dengan slug dan diberi harga dalam sen, seperti pada tutorial Authentication:

```typescript
@@filename(src/products/product)
export interface Product {
  /** A slug, such as `salmon-kibble-2kg`. */
  id: string;
  name: string;
  /** In cents. */
  price: number;
  published: boolean;
}

export type ProductInput = Omit<Product, 'id'>;
```

Sebuah policy adalah class yang diberi decorator `@Policy()`. Setiap method yang parameter pertamanya adalah user dan mengembalikan `boolean` atau `Promise<boolean>` disebut **ability**. Hanya nilai literal `true` yang mengizinkan. Nilai lainnya menolak, bahkan nilai truthy.

```typescript
@@filename(src/products/product.policy)
import { Policy } from '@nestjs/authorization';
import type { User } from '../users/user.js';
import type { Product } from './product.js';

const isStaff = (user: User | null) => !!user?.roles.includes('staff');

@Policy()
export class ProductPolicy {
  // `null` is a guest. Everyone sees published products; staff also see drafts.
  view(user: User | null, product: Product) {
    return product.published || isStaff(user);
  }

  viewDrafts(user: User | null) {
    return isStaff(user);
  }

  create(user: User | null) {
    return isStaff(user);
  }

  update(user: User | null) {
    return isStaff(user);
  }
}
```

Tipe parameter user merupakan sebuah keputusan. `User | null` berarti ability tersebut juga berjalan untuk tamu, yang datang sebagai `null`. Tamu dapat menelusuri katalog, sehingga setiap ability di sini menerima `null`, dan `view` serta `viewDrafts` memberikan jawaban nyata kepada tamu.

`ProductsService` menggunakan policy dengan dua cara. `can()` menghasilkan `true` atau `false`; di sini ia menentukan apakah daftar menyertakan draf. `authorize()` melempar error ketika ability menolak, sehingga `findOne()` tidak pernah mengembalikan draf kepada seseorang yang tidak boleh melihatnya.

```typescript
@@filename(src/products/products.service)
import { Injectable, NotFoundException } from '@nestjs/common';
import { AuthorizationService } from '@nestjs/authorization';
import type { User } from '../users/user.js';
import type { Product, ProductInput } from './product.js';
import { ProductPolicy } from './product.policy.js';

@Injectable()
export class ProductsService {
  // Stands in for your products table.
  private readonly products: Product[] = [
    { id: 'salmon-kibble-2kg', name: 'Salmon kibble, 2 kg', price: 2499, published: true },
    { id: 'clumping-litter-10l', name: 'Clumping litter, 10 l', price: 1599, published: true },
    { id: 'heated-cat-bed', name: 'Heated cat bed', price: 5499, published: false },
  ];

  constructor(private readonly authorizationService: AuthorizationService) {}

  async findAll(user: User | null) {
    const withDrafts = await this.authorizationService.can(ProductPolicy, 'viewDrafts', user);
    return withDrafts ? this.products : this.products.filter((product) => product.published);
  }

  async findOne(user: User | null, id: string) {
    const product = this.find(id);
    await this.authorizationService.authorize(ProductPolicy, 'view', user, product);
    return product;
  }

  create(input: ProductInput) {
    const product = { ...input, id: slug(input.name) };
    this.products.push(product);
    return product;
  }

  update(id: string, changes: Partial<ProductInput>) {
    return Object.assign(this.find(id), changes);
  }

  remove(id: string) {
    this.products.splice(this.products.indexOf(this.find(id)), 1);
  }

  private find(id: string) {
    const product = this.products.find((product) => product.id === id);
    if (!product) {
      throw new NotFoundException();
    }
    return product;
  }
}

/** `Sisal scratching post` → `sisal-scratching-post`. */
const slug = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
```

Membuat dan memperbarui produk tidak bergantung pada record tertentu, sehingga pemeriksaan tersebut diletakkan pada route. Body dari route tersebut berupa DTO, baik sebagai class maupun schema Zod; pembaruan menerima subset mana pun dari field produk baru:

```typescript
@@filename(src/products/products.dto)
import { PartialType } from '@nestjs/mapped-types';
import { IsBoolean, IsPositive, IsString, MinLength } from 'class-validator';

export class CreateProductDto {
  @IsString()
  @MinLength(1)
  name: string;

  @IsPositive()
  price: number;

  @IsBoolean()
  published: boolean;
}

/** Any subset of the fields above. */
export class UpdateProductDto extends PartialType(CreateProductDto) {}
```

```typescript
@@filename(src/products/products.schemas)
import { z } from 'zod';

export const createProductSchema = z.object({
  name: z.string().min(1),
  price: z.number().positive(),
  published: z.boolean(),
});
export type CreateProductDto = z.infer<typeof createProductSchema>;

/** Any subset of the fields above. */
export const updateProductSchema = createProductSchema.partial();
export type UpdateProductDto = z.infer<typeof updateProductSchema>;
```

`@Can(ProductPolicy, 'create')` membuat guard memanggil `create(user)` sebelum handler berjalan:

```typescript
@@filename(src/products/products.controller)
import { Body, Controller, Get, Param, Patch, Post } from '@nestjs/common';
import { Authenticate, CurrentUser } from '@nestjs/authentication';
import { Can } from '@nestjs/authorization';
import type { User } from '../users/user.js';
import { ProductPolicy } from './product.policy.js';
import { CreateProductDto, UpdateProductDto } from './products.dto.js';
import { ProductsService } from './products.service.js';

@Controller('products')
export class ProductsController {
  constructor(private readonly productsService: ProductsService) {}

  @Get()
  @Authenticate({ optional: true })
  @Can.Anyone()
  findAll(@CurrentUser() user: User | null) {
    return this.productsService.findAll(user);
  }

  @Get(':id')
  @Authenticate({ optional: true })
  @Can.Anyone()
  findOne(@CurrentUser() user: User | null, @Param('id') id: string) {
    return this.productsService.findOne(user, id);
  }

  @Post()
  @Can(ProductPolicy, 'create')
  create(@Body() input: CreateProductDto) {
    return this.productsService.create(input);
  }

  @Patch(':id')
  @Can(ProductPolicy, 'update')
  update(@Param('id') id: string, @Body() changes: UpdateProductDto) {
    return this.productsService.update(id, changes);
  }
}
```

Dengan schema Zod, parameter body mendeklarasikan schema-nya alih-alih sebuah class:

```typescript
@@filename(src/products/products.controller)
import { createProductSchema, updateProductSchema, type CreateProductDto, type UpdateProductDto } from './products.schemas.js';
// ...
@Post()
@Can(ProductPolicy, 'create')
create(@Body({ schema: createProductSchema }) input: CreateProductDto) {
  return this.productsService.create(input);
}

@Patch(':id')
@Can(ProductPolicy, 'update')
update(@Param('id') id: string, @Body({ schema: updateProductSchema }) changes: UpdateProductDto) {
  return this.productsService.update(id, changes);
}
```

Apakah sebuah route mengizinkan tamu adalah keputusan autentikasi, bukan keputusan policy. Route baca menggunakan `@Authenticate()` dengan `optional: true`: request dengan token yang valid mendapatkan user-nya, dan request tanpa token tetap dilanjutkan dengan `null`, yang kemudian diinjeksi oleh `@CurrentUser()`. Tanpa decorator tersebut, tamu akan mendapatkan 401 sebelum policy apa pun berjalan. Jika menggunakan `@Public()`, autentikasi akan mengabaikan token sepenuhnya, sehingga Sam akan menelusuri sebagai tamu dan tidak pernah melihat draf.

Route baca melakukan pemeriksaan di dalam service, sehingga mendeklarasikan `@Can.Anyone()`: siapa pun yang diloloskan autentikasi dapat memanggilnya, dan `ProductsService` menentukan apa yang dilihat setiap pemanggil. Tanpanya, guard akan menolak mereka.

`@Can()` diperiksa tipenya (type-checked). Ability yang salah ketik tidak akan dikompilasi:

```typescript
@Post()
@Can(ProductPolicy, 'craete')
// error TS2345: Argument of type '"craete"' is not assignable to parameter of type '"create" | "update" | "view" | "viewDrafts"'.
create(@Body() input: CreateProductDto) {}
```

Error tersebut mencantumkan ability yang dapat digunakan pada route: yaitu ability yang parameter user-nya menerima `null`, karena guard tidak dapat mengetahui apakah sebuah route memiliki user. `view` adalah salah satunya, tetapi `@Can(ProductPolicy, 'view')` tetap tidak dikompilasi (`Expected 3 arguments, but got 2`): `view` juga menerima produk, dan guard tidak memiliki objek produk untuk diteruskan. Pemeriksaan yang membutuhkan record harus diletakkan di dalam service, seperti pada `findOne()`. Pemeriksaan yang hanya membutuhkan id dari URL dapat tetap diletakkan pada route, seperti yang ditunjukkan oleh [Memeriksa parameter route](/security/authorization#memeriksa-parameter-route).

Terakhir, daftarkan policy tersebut sebagai provider dari module fiturnya:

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

Tambahkan `ProductsModule` ke `imports` milik `AppModule`. `@Policy()` juga menjadikan class tersebut dapat diinjeksi, dan module otorisasi akan menemukan setiap provider policy di dalam aplikasi, di mana pun ia didaftarkan. Sebagai alternatif, daftarkan policy dalam opsi `policies` pada `AuthorizationModule.forRoot()`.

> info **Petunjuk** Jika sebuah `@Can()` menunjuk ke policy yang tidak didaftarkan oleh siapa pun, aplikasi akan menolak untuk berjalan, dan pesan error akan menyebutkan nama handler tersebut.

#### Memeriksa pesanan per record

Sebuah pesanan sama seperti pada tutorial Authentication: pesanan tersebut milik seorang pelanggan berdasarkan `userId`, dan melewati beberapa status:

```typescript
@@filename(src/orders/order)
export interface OrderItem {
  productId: string;
  quantity: number;
}

export interface Order {
  id: string;
  userId: string;
  items: OrderItem[];
  /** In cents. */
  total: number;
  status: 'pending' | 'paid' | 'shipped' | 'refunded';
}
```

Apakah Alice boleh melihat salah satu pesanan Bob bergantung pada pesanan tersebut, sehingga ability ini menerima pesanan sebagai argumen kedua:

```typescript
@@filename(src/orders/order.policy)
import { Policy } from '@nestjs/authorization';
import type { User } from '../users/user.js';
import type { Order } from './order.js';

@Policy()
export class OrderPolicy {
  viewAll(user: User) {
    return user.roles.includes('staff');
  }

  // Customers see their own orders; staff see everyone's.
  view(user: User, order: Order) {
    return order.userId === user.id || user.roles.includes('staff');
  }

  // Staff refund paid orders. Pending, shipped and refunded orders
  // can't be refunded by anyone.
  refund(user: User, order: Order) {
    return user.roles.includes('staff') && order.status === 'paid';
  }
}
```

Ability ini menerima `User`, bukan `User | null`. Setiap route pesanan memerlukan user yang sudah masuk, dan ability yang hanya dipanggil oleh service boleh menyatakannya demikian. Kompilator kemudian memaksa pemanggil untuk memastikan user tidak hilang sebelum melakukan pemeriksaan.

Empat pesanan demo menggantikan tabel pesanan, dengan id tetap seperti akun demo: Alice memiliki satu pesanan yang sudah dibayar dan satu yang sudah dikirim, Bob memiliki satu pesanan yang sudah dibayar berupa lima kantong pakan salmon (124.95, yang penting ketika [sebuah policy menginjeksi service](/security/authorization#suntikkan-service-ke-dalam-policy)) dan satu pesanan yang masih tertunda:

```typescript
@@filename(src/orders/demo-orders)
import { alice, bob } from '../users/demo-users.js';
import type { Order } from './order.js';

/** The demo orders: Alice has a paid and a shipped one, Bob a paid and a pending one. */
export const alicePaid: Order = {
  id: 'b69f25e7-db50-4abe-86d3-2ef2bd148009',
  userId: alice.id,
  items: [{ productId: 'salmon-kibble-2kg', quantity: 1 }],
  total: 2499,
  status: 'paid',
};

export const aliceShipped: Order = {
  id: 'd626a0c1-4122-4f83-ab7a-b009c26f35c7',
  userId: alice.id,
  items: [{ productId: 'clumping-litter-10l', quantity: 1 }],
  total: 1599,
  status: 'shipped',
};

export const bobPaid: Order = {
  id: '0ea8343b-879d-4b83-884b-6d5bb02f802f',
  userId: bob.id,
  items: [{ productId: 'salmon-kibble-2kg', quantity: 5 }],
  total: 12495,
  status: 'paid',
};

export const bobPending: Order = {
  id: '7e7023d3-cb2a-48d2-8c4e-20c07e6b8c06',
  userId: bob.id,
  items: [{ productId: 'clumping-litter-10l', quantity: 1 }],
  total: 1599,
  status: 'pending',
};

export const demoOrders = [alicePaid, aliceShipped, bobPaid, bobPending];
```

`OrdersService` memuat pesanan tersebut, lalu mengotorisasi terhadapnya:

```typescript
@@filename(src/orders/orders.service)
import { Injectable, NotFoundException } from '@nestjs/common';
import { AuthorizationService } from '@nestjs/authorization';
import type { User } from '../users/user.js';
import { demoOrders } from './demo-orders.js';
import type { Order } from './order.js';
import { OrderPolicy } from './order.policy.js';

@Injectable()
export class OrdersService {
  // Stands in for your orders table: copies, since a refund changes an order's status.
  private readonly orders: Order[] = demoOrders.map((order) => ({ ...order }));

  constructor(private readonly authorizationService: AuthorizationService) {}

  async findAll(user: User) {
    // Filter lists in the query; policies check one record at a time.
    return (await this.authorizationService.can(OrderPolicy, 'viewAll', user))
      ? this.orders
      : this.orders.filter((order) => order.userId === user.id);
  }

  async findOne(user: User, id: string) {
    const order = this.find(id);
    await this.authorizationService.authorize(OrderPolicy, 'view', user, order);
    return order;
  }

  async refund(user: User, id: string) {
    const order = this.find(id);
    await this.authorizationService.authorize(OrderPolicy, 'refund', user, order);
    // Refund the payment through the payment provider here, then record it.
    order.status = 'refunded';
    return order;
  }

  private find(id: string) {
    const order = this.orders.find((order) => order.id === id);
    if (!order) {
      throw new NotFoundException();
    }
    return order;
  }
}
```

Segala sesuatu setelah class policy diberi tipe dari signature ability: nama ability, user, dan pesanan. Ability yang salah ketik, pesanan yang tidak ada, atau objek yang bukan `Order` tidak akan dikompilasi, begitu pula user yang mungkin bernilai `null`:

```typescript
async show(user: User | null, order: Order) {
  await this.authorizationService.authorize(OrderPolicy, 'view', user, order);
  // error TS2345: Argument of type 'User | null' is not assignable to parameter of type 'User'.
}
```

Daftar tidak memeriksa pesanan satu per satu. Ia mengajukan pertanyaan yang dapat digunakan oleh query (apakah user ini boleh melihat semua pesanan?) dan memfilternya di dalam database. Memeriksa setiap baris setelah memuat semuanya akan mengambil terlalu banyak data dan merusak pagination.

Memeriksa di dalam service alih-alih di controller berarti setiap pemanggil mendapatkan aturan yang sama: controller, GraphQL resolver, atau queue worker yang memproses permintaan pengembalian dana.

Controller meneruskan user yang sudah masuk. `OrdersService` pada tutorial Authentication membacanya dari `AuthenticationContext`; di sini user adalah sebuah parameter, sehingga signature service menyatakan izin siapa yang sedang diperiksa, dan queue worker dapat memanggilnya untuk user tertentu. Setiap route melakukan pemeriksaan di dalam service, sehingga masing-masing mendeklarasikan `@Can.Anyone()`:

```typescript
@@filename(src/orders/orders.controller)
import { Controller, Get, HttpCode, Param, Post } from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { Can } from '@nestjs/authorization';
import type { User } from '../users/user.js';
import { OrdersService } from './orders.service.js';

@Controller('orders')
export class OrdersController {
  constructor(private readonly ordersService: OrdersService) {}

  @Get()
  @Can.Anyone()
  findAll(@CurrentUser() user: User) {
    return this.ordersService.findAll(user);
  }

  @Get(':id')
  @Can.Anyone()
  findOne(@CurrentUser() user: User, @Param('id') id: string) {
    return this.ordersService.findOne(user, id);
  }

  @Post(':id/refund')
  @HttpCode(200)
  @Can.Anyone()
  refund(@CurrentUser() user: User, @Param('id') id: string) {
    return this.ordersService.refund(user, id);
  }
}
```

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

Tambahkan `OrdersModule` ke `imports` milik `AppModule`. Alice kini mendapatkan kedua pesanannya dari `GET /orders`, dan kode 403 dari `GET /orders/:id` untuk salah satu pesanan Bob.

> info **Petunjuk** Kode 403 mengonfirmasi bahwa pesanan tersebut memang ada. Jika hal itu penting, misalnya ketika id bersifat berurutan dan mudah ditebak, periksa dengan `can()` lalu lempar `NotFoundException` sebagai gantinya.

#### Memeriksa parameter route

Beberapa pemeriksaan membutuhkan argumen tetapi tidak membutuhkan record. Staf mencari pesanan pelanggan di `GET /customers/:customerId/orders`, dan pelanggan juga boleh melihat daftar pesanan mereka sendiri di sana. Apakah Alice boleh memanggilnya hanya bergantung pada id di URL, sehingga tidak ada yang perlu dimuat sebelum memeriksa. Tambahkan ability untuk itu ke `OrderPolicy`:

```typescript
@@filename(src/orders/order.policy)
// Customers list their own orders; staff list anyone's. A guest is denied.
viewOrdersOf(user: User | null, customerId: string) {
  return !!user && (user.id === customerId || user.roles.includes('staff'));
}
```

Berbeda dengan ability lain di `OrderPolicy`, yang satu ini menerima `User | null`, karena ability route harus menerima tamu. Route memeriksanya dengan `@Can()`, yang argumen ketiganya membaca argumen setelah user dari pemanggilan:

```typescript
@@filename(src/orders/customer-orders.controller)
import { Controller, Get, Param } from '@nestjs/common';
import { Can } from '@nestjs/authorization';
import { OrderPolicy } from './order.policy.js';
import { OrdersService } from './orders.service.js';

@Controller('customers/:customerId/orders')
export class CustomerOrdersController {
  constructor(private readonly ordersService: OrdersService) {}

  @Get()
  @Can(OrderPolicy, 'viewOrdersOf', (context) => [context.switchToHttp().getRequest().params.customerId])
  findAll(@Param('customerId') customerId: string) {
    return this.ordersService.findByCustomer(customerId);
  }
}
```

`OrdersService` mendapatkan sebuah method yang memfilter berdasarkan pelanggan, tanpa pemeriksaannya sendiri, karena route sudah melakukannya:

```typescript
@@filename(src/orders/orders.service)
findByCustomer(customerId: string) {
  return this.orders.filter((order) => order.userId === customerId);
}
```

Tambahkan controller ke `controllers` milik `OrdersModule`. Alice kini mendapatkan pesanannya dari `GET /customers/<Alice's id>/orders` dan kode 403 untuk pesanan Bob, Sam mendapatkan keduanya, dan tamu mendapatkan kode 401.

Fungsi tersebut diberi tipe oleh parameter milik ability itu sendiri. Membiarkannya kosong tidak akan dikompilasi ketika ability menerima lebih dari sekadar user, dan begitu pula jika mengembalikan tipe yang salah:

```typescript
@Get()
@Can(OrderPolicy, 'viewOrdersOf')
// error TS2554: Expected 3 arguments, but got 2.
findAll() {}

@Get()
@Can(OrderPolicy, 'viewOrdersOf', () => [42])
// error TS2322: Type 'number' is not assignable to type 'string'.
findAll() {}
```

Fungsi ini berjalan di dalam guard, sebelum pipe mana pun, sehingga ia menerima nilai sebagaimana dikirimkan oleh transport: parameter route berupa string, dan belum ada yang divalidasi. `ParseUUIDPipe` pada `customerId` berjalan setelah pemeriksaan, dan id yang tidak boleh dilihat user akan mendapatkan kode 403, bukan 400. Error yang dilempar fungsi tersebut, seperti `BadRequestException` untuk parameter yang hilang, sampai ke klien HTTP apa adanya. Pada WebSockets dan microservices, Nest melaporkan `HttpException` dari guard mana pun, termasuk fungsi ini, sebagai internal error, jadi lempar `WsException` atau `RpcException` di sana. Event penolakan membawa apa yang dibaca fungsi tersebut di dalam `args`-nya.

Teruskan identifier dan scope, bukan record. Memuat pesanan di dalam guard akan memuatnya dua kali, sekali untuk pemeriksaan dan sekali di dalam handler, lalu menjawab 403 sebelum handler dapat menjawab 404. Itulah mengapa `GET /orders/:id` memeriksanya di dalam service.

Fungsi yang dideklarasikan secara terpisah mengembalikan array alih-alih tuple yang dijelaskan oleh parameter ability, jadi akhiri dengan `as const`. Hal itu membuat helper kecil dapat digunakan kembali di berbagai route:

```typescript
@@filename(src/common/param)
import type { ExecutionContext } from '@nestjs/common';

/** Reads one route param for `@Can()`. */
export const param = (name: string) => (context: ExecutionContext) =>
  [context.switchToHttp().getRequest().params[name] as string] as const;
```

```typescript
@Can(OrderPolicy, 'viewOrdersOf', param('customerId'))
```

Pada transport lainnya, baca argumen dari context-nya sendiri: `GqlExecutionContext.create(context).getArgs()` untuk argumen operasi GraphQL, `context.switchToWs().getData()` untuk pesan WebSocket, dan `context.switchToRpc().getData()` untuk pesan microservice.

#### Izinkan admin masuk dengan `before()`

Admin dapat melakukan apa pun pada katalog, termasuk menghapus produk, yang tidak boleh dilakukan oleh siapa pun lainnya. Daripada menambahkan pemeriksaan admin ke setiap kemampuan, berikan policy sebuah hook `before()`:

```typescript
@@filename(src/products/product.policy)
import { Policy, type PolicyBefore } from '@nestjs/authorization';
import type { User } from '../users/user.js';
import type { Product } from './product.js';

const isStaff = (user: User | null) => !!user?.roles.includes('staff');

@Policy()
export class ProductPolicy implements PolicyBefore<User> {
  // Admins pass every check below, including abilities added later.
  before(user: User | null) {
    if (user?.roles.includes('admin')) {
      return true;
    }
  }

  // `null` is a guest. Everyone sees published products; staff also see drafts.
  view(user: User | null, product: Product) {
    return product.published || isStaff(user);
  }

  viewDrafts(user: User | null) {
    return isStaff(user);
  }

  create(user: User | null) {
    return isStaff(user);
  }

  update(user: User | null) {
    return isStaff(user);
  }

  // Nobody but admins, who get through in before().
  delete(_user: User | null) {
    return false;
  }
}
```

`before()` dijalankan sebelum setiap kemampuan pada policy-nya, baik untuk pemeriksaan route maupun pemeriksaan service. Method ini menerima pengguna, nama kemampuan, dan argumen kemampuan tersebut. Kembalikan `true` untuk mengizinkan, `false` untuk menolak, atau tidak mengembalikan apa pun agar kemampuan tersebut yang memutuskan. Tamu juga mencapai `before()`, sehingga parameter penggunanya harus menerima `null`. `before(user: User)` tidak dapat dikompilasi, baik class tersebut mengimplementasikan `PolicyBefore<User>` maupun tidak.

Tambahkan route yang menggunakan kemampuan baru tersebut ke `ProductsController`, dan impor `Delete` serta `HttpCode` dari `@nestjs/common`:

```typescript
@@filename(src/products/products.controller)
@Delete(':id')
@HttpCode(204)
@Can(ProductPolicy, 'delete')
remove(@Param('id') id: string) {
  this.productsService.remove(id);
}
```

Sam sekarang mendapatkan 403 dari `DELETE /products/clumping-litter-10l`, dan Ada mendapatkan 204.

> warning **Peringatan** `before()` melewati setiap kemampuan pada policy-nya, termasuk aturan yang seharusnya mengikat semua orang. Itulah sebabnya `OrderPolicy` tidak mendapatkan pengecualian admin: "tidak seorang pun boleh mengembalikan dana pesanan yang sudah dikirim" harus berlaku untuk Ada juga. Jika suatu policy memerlukan keduanya, periksa nama kemampuan yang diterima `before()`, dan jangan kembalikan apa pun untuk kemampuan yang tidak boleh dilewati. Implementasikan `PolicyBefore<User, Ability<OrderPolicy>>` dan beri tipe nama sebagai `Ability<OrderPolicy>`, sehingga pengecualian yang salah ketik tidak dapat dikompilasi.

#### Suntikkan service ke dalam policy

Bagian keuangan membatasi jumlah maksimal yang boleh dikembalikan dananya oleh setiap staf secara mandiri: 100.00 secara default, lebih besar untuk beberapa orang. Batas tersebut berada di luar policy, di dalam sebuah service yang akan membaca tabel atau service konfigurasi:

```typescript
@@filename(src/orders/refund-limits.service)
import { Injectable } from '@nestjs/common';
import { ada } from '../users/demo-users.js';
import type { User } from '../users/user.js';

@Injectable()
export class RefundLimitsService {
  // Per-person limits set by finance, in cents, by user id. Stands in for a table or a config service.
  private readonly limits = new Map<string, number>([[ada.id, 100_000]]);

  async maxRefundFor(user: User): Promise<number> {
    return this.limits.get(user.id) ?? 10_000;
  }
}
```

Karena policy adalah sebuah provider, policy menyuntikkan service tersebut melalui konstruktornya. Kemampuan `refund` menjadi `async`:

```typescript
@@filename(src/orders/order.policy)
import { Policy } from '@nestjs/authorization';
import type { User } from '../users/user.js';
import type { Order } from './order.js';
import { RefundLimitsService } from './refund-limits.service.js';

@Policy()
export class OrderPolicy {
  constructor(private readonly refundLimitsService: RefundLimitsService) {}

  viewAll(user: User) {
    return user.roles.includes('staff');
  }

  // Customers see their own orders; staff see everyone's.
  view(user: User, order: Order) {
    return order.userId === user.id || user.roles.includes('staff');
  }

  // Customers list their own orders; staff list anyone's. A guest is denied.
  viewOrdersOf(user: User | null, customerId: string) {
    return !!user && (user.id === customerId || user.roles.includes('staff'));
  }

  // Staff refund paid orders up to their limit. Pending, shipped and
  // refunded orders can't be refunded by anyone.
  async refund(user: User, order: Order) {
    if (!user.roles.includes('staff') || order.status !== 'paid') {
      return false;
    }
    return order.total <= (await this.refundLimitsService.maxRefundFor(user));
  }
}
```

`authorize()`, `can()`, dan guard semuanya menunggu (await) kemampuan async, sehingga `OrdersService` tidak berubah. Daftarkan service di sebelah policy:

```typescript
@@filename(src/orders/orders.module)
import { Module } from '@nestjs/common';
import { CustomerOrdersController } from './customer-orders.controller.js';
import { OrderPolicy } from './order.policy.js';
import { OrdersController } from './orders.controller.js';
import { OrdersService } from './orders.service.js';
import { RefundLimitsService } from './refund-limits.service.js';

@Module({
  controllers: [OrdersController, CustomerOrdersController],
  providers: [OrdersService, OrderPolicy, RefundLimitsService],
})
export class OrdersModule {}
```

Karena `OrderPolicy` terdaftar di `OrdersModule`, policy tersebut dapat menyuntikkan provider dari module itu. Policy yang tercantum dalam opsi `policies` pada `forRoot()` berada di module otorisasi, dan memerlukan opsi `imports` untuk menjangkau dependensinya.

Pesanan Bob yang telah dibayar berjumlah 124.95. Sam (batas 100.00) sekarang mendapatkan 403 saat mencoba mengembalikan dananya, dan Ada (batas 1,000.00) berhasil.

> warning **Peringatan** Policy harus berupa singleton. Policy yang bersifat request-scoped atau transient, atau yang bergantung pada provider request-scoped, akan melempar error saat startup. Jauhkan state per-request dari policy, dan teruskan apa yang dibutuhkan sebuah kemampuan sebagai argumen.

#### Bedakan tamu dari pengguna yang dilarang, dan ekspos izin

Request yang ditolak mendapatkan 401 atau 403, bergantung pada siapa yang meminta dan di mana:

| Pemanggil         | Route                                                                          | Status                                             | Berasal dari                             |
| -------------- | ------------------------------------------------------------------------------ | -------------------------------------------------- | -------------------------------------- |
| Tamu          | Memerlukan proses masuk (default), seperti `POST /products` atau `GET /orders`      | 401, dengan `WWW-Authenticate: Bearer realm="store"` | Autentikasi, sebelum policy apa pun berjalan |
| Tamu          | Autentikasi opsional, dan policy menolak `null`, seperti produk draf | 401                                                | Otorisasi                          |
| Pengguna yang sudah masuk | Policy menolak, seperti Alice pada `POST /products` atau pada salah satu pesanan Bob | 403                                                | Otorisasi                          |

Otorisasi tidak pernah memutuskan apakah suatu route memerlukan pengguna; itu adalah tugas autentikasi. Ketika suatu policy menolak tamu, package menjawab 401 ("masuk dan coba lagi") alih-alih 403 ("tidak pernah"), karena proses masuk mungkin mengubah jawabannya.

`authorize()` sendiri melempar `AuthorizationError`, yang `reason`-nya adalah `unauthenticated` atau `forbidden`, dan `status`-nya adalah 401 atau 403 yang sesuai. Ini bukan pengecualian HTTP, karena service yang sama juga berjalan di queue worker dan WebSocket gateway. Saat error keluar dari handler, `AuthorizationModule` mengubahnya menjadi `UnauthorizedException` atau `ForbiddenException` yang dilempar oleh guard, dengan body yang sama, sehingga exception filter dan klien menangani keduanya seperti error HTTP lainnya. Di WebSocket gateway dan microservice handler, error ini menjadi `WsException` atau `RpcException`. Body 403 tidak menyebutkan nama kemampuan tersebut.

`can()` tidak pernah melempar error saat terjadi penolakan. Method ini menghasilkan `false` baik untuk tamu maupun pengguna yang dilarang, yang menjadikannya alat yang tepat untuk membentuk response. Berikan setiap pesanan flag `canRefund`, sehingga frontend menampilkan tombol pengembalian dana tanpa menduplikasi aturan:

```typescript
@@filename(src/orders/orders.service)
import { Injectable, NotFoundException } from '@nestjs/common';
import { AuthorizationService } from '@nestjs/authorization';
import type { User } from '../users/user.js';
import { demoOrders } from './demo-orders.js';
import type { Order } from './order.js';
import { OrderPolicy } from './order.policy.js';

export type OrderView = Order & { canRefund: boolean };

@Injectable()
export class OrdersService {
  // Stands in for your orders table: copies, since a refund changes an order's status.
  private readonly orders: Order[] = demoOrders.map((order) => ({ ...order }));

  constructor(private readonly authorizationService: AuthorizationService) {}

  async findAll(user: User): Promise<OrderView[]> {
    // Filter lists in the query; policies check one record at a time.
    const orders = (await this.authorizationService.can(OrderPolicy, 'viewAll', user))
      ? this.orders
      : this.orders.filter((order) => order.userId === user.id);
    return Promise.all(orders.map((order) => this.toView(user, order)));
  }

  async findOne(user: User, id: string): Promise<OrderView> {
    const order = this.find(id);
    await this.authorizationService.authorize(OrderPolicy, 'view', user, order);
    return this.toView(user, order);
  }

  async refund(user: User, id: string): Promise<OrderView> {
    const order = this.find(id);
    await this.authorizationService.authorize(OrderPolicy, 'refund', user, order);
    // Refund the payment through the payment provider here, then record it.
    order.status = 'refunded';
    return this.toView(user, order);
  }

  private async toView(user: User, order: Order): Promise<OrderView> {
    return { ...order, canRefund: await this.authorizationService.can(OrderPolicy, 'refund', user, order) };
  }

  private find(id: string) {
    const order = this.orders.find((order) => order.id === id);
    if (!order) {
      throw new NotFoundException();
    }
    return order;
  }
}
```

Flag tersebut berasal dari kemampuan `refund` yang sama yang diberlakukan oleh `POST /orders/:id/refund`, sehingga tombol dan endpoint tidak mungkin saling bertentangan. Sam melihat `canRefund: true` pada pesanan Alice yang telah dibayar dan `false` pada pesanan Bob, yang melebihi batasnya. Ada melihat `true` pada keduanya.

#### Cobalah

Jalankan aplikasi dengan berkas `.env` yang menyimpan secret penandatanganan:

```bash
$ npm run start:dev -- --env-file .env
```

Di terminal lain, login sebagai Alice, Sam, dan Ada. `--json` (curl 7.82 atau yang lebih baru) mengirim `POST` dengan body JSON, dan helper `token` menggunakan [jq](https://jqlang.org/) untuk mengekstrak access token:

```bash
$ token() { curl -s localhost:3000/auth/token --json "{\"email\":\"$1@example.com\",\"password\":\"catnip4all\"}" | jq -r .accessToken; }
$ ALICE=$(token alice) SAM=$(token sam) ADA=$(token ada)
```

Tamu melihat produk yang sudah dipublikasikan. Staf juga melihat drafnya:

```bash
$ curl localhost:3000/products
[{"id":"salmon-kibble-2kg","name":"Salmon kibble, 2 kg","price":2499,"published":true},{"id":"clumping-litter-10l","name":"Clumping litter, 10 l","price":1599,"published":true}]

$ curl -s localhost:3000/products -H "Authorization: Bearer $SAM" | jq -c '.[] | {id, published}'
{"id":"salmon-kibble-2kg","published":true}
{"id":"clumping-litter-10l","published":true}
{"id":"heated-cat-bed","published":false}
```

Draf itu sendiri menghasilkan 401 untuk tamu dan 403 untuk pelanggan. Header response diringkas di sini dan di bawah:

```bash
$ curl -i localhost:3000/products/heated-cat-bed
HTTP/1.1 401 Unauthorized
{"message":"Unauthorized","statusCode":401}

$ curl -i localhost:3000/products/heated-cat-bed -H "Authorization: Bearer $ALICE"
HTTP/1.1 403 Forbidden
{"message":"Forbidden","statusCode":403}
```

Hanya staf yang menambahkan produk. Autentikasi menghentikan tamu, dan `@Can()` menghentikan Alice:

```bash
$ curl -i localhost:3000/products --json '{"name":"Sisal scratching post","price":3999,"published":false}'
HTTP/1.1 401 Unauthorized
WWW-Authenticate: Bearer realm="store"
{"message":"Unauthorized","statusCode":401}

$ curl -i localhost:3000/products -H "Authorization: Bearer $ALICE" --json '{"name":"Sisal scratching post","price":3999,"published":false}'
HTTP/1.1 403 Forbidden
{"message":"Forbidden","statusCode":403}

$ curl localhost:3000/products -H "Authorization: Bearer $SAM" --json '{"name":"Sisal scratching post","price":3999,"published":false}'
{"name":"Sisal scratching post","price":3999,"published":false,"id":"sisal-scratching-post"}
```

Alice melihat pesanannya sendiri dan tidak dapat me-refund keduanya. Sam melihat setiap pesanan, dengan penanda `canRefund` miliknya sendiri. Pesanan Bob yang sudah dibayar tidak dapat diakses oleh Alice:

```bash
$ curl -s localhost:3000/orders -H "Authorization: Bearer $ALICE" | jq -c '.[] | {id, status, canRefund}'
{"id":"b69f25e7-db50-4abe-86d3-2ef2bd148009","status":"paid","canRefund":false}
{"id":"d626a0c1-4122-4f83-ab7a-b009c26f35c7","status":"shipped","canRefund":false}

$ curl -s localhost:3000/orders -H "Authorization: Bearer $SAM" | jq -c '.[] | {id, status, total, canRefund}'
{"id":"b69f25e7-db50-4abe-86d3-2ef2bd148009","status":"paid","total":2499,"canRefund":true}
{"id":"d626a0c1-4122-4f83-ab7a-b009c26f35c7","status":"shipped","total":1599,"canRefund":false}
{"id":"0ea8343b-879d-4b83-884b-6d5bb02f802f","status":"paid","total":12495,"canRefund":false}
{"id":"7e7023d3-cb2a-48d2-8c4e-20c07e6b8c06","status":"pending","total":1599,"canRefund":false}

$ curl -i localhost:3000/orders/0ea8343b-879d-4b83-884b-6d5bb02f802f -H "Authorization: Bearer $ALICE"
HTTP/1.1 403 Forbidden
{"message":"Forbidden","statusCode":403}
```

Sam me-refund pesanan Alice yang sudah dibayar, tetapi tidak pesanan yang sudah dikirim, dan tidak pesanan Bob yang melebihi batasnya. Ada juga tidak dapat me-refund pesanan yang sudah dikirim, tetapi pesanan Bob berada dalam batasnya:

```bash
$ curl -s -X POST localhost:3000/orders/b69f25e7-db50-4abe-86d3-2ef2bd148009/refund -H "Authorization: Bearer $SAM" | jq -c '{id, status, canRefund}'
{"id":"b69f25e7-db50-4abe-86d3-2ef2bd148009","status":"refunded","canRefund":false}

$ curl -i -X POST localhost:3000/orders/d626a0c1-4122-4f83-ab7a-b009c26f35c7/refund -H "Authorization: Bearer $SAM"
HTTP/1.1 403 Forbidden
{"message":"Forbidden","statusCode":403}

$ curl -i -X POST localhost:3000/orders/0ea8343b-879d-4b83-884b-6d5bb02f802f/refund -H "Authorization: Bearer $SAM"
HTTP/1.1 403 Forbidden
{"message":"Forbidden","statusCode":403}

$ curl -i -X POST localhost:3000/orders/d626a0c1-4122-4f83-ab7a-b009c26f35c7/refund -H "Authorization: Bearer $ADA"
HTTP/1.1 403 Forbidden
{"message":"Forbidden","statusCode":403}

$ curl -s -X POST localhost:3000/orders/0ea8343b-879d-4b83-884b-6d5bb02f802f/refund -H "Authorization: Bearer $ADA" | jq -c '{id, status, canRefund}'
{"id":"0ea8343b-879d-4b83-884b-6d5bb02f802f","status":"refunded","canRefund":false}
```

Hanya admin yang dapat menghapus produk:

```bash
$ curl -i -X DELETE localhost:3000/products/clumping-litter-10l -H "Authorization: Bearer $SAM"
HTTP/1.1 403 Forbidden
{"message":"Forbidden","statusCode":403}

$ curl -i -X DELETE localhost:3000/products/clumping-litter-10l -H "Authorization: Bearer $ADA"
HTTP/1.1 204 No Content
```

#### Pengujian

Pengujian end-to-end menjalankan bootstrap seluruh aplikasi, login melalui endpoint asli, dan memeriksa aturan melalui HTTP. Seperti pada tutorial Autentikasi, scrypt sengaja dibuat lambat, sehingga pengujian mengganti `PasswordHasher` dengan yang lebih murah, dan aplikasi membaca `JWT_SECRET` saat bootstrap, sehingga konfigurasi pengujian menyediakannya:

```typescript
@@filename(vitest.config)
export default defineConfig({
  // ...
  test: {
    // ...
    env: {
      JWT_SECRET: 'test-only-jwt-secret-of-at-least-32-bytes',
    },
  },
});
```

```typescript
@@filename(test/orders.e2e-spec)
import type { INestApplication } from '@nestjs/common';
import { PasswordHasher } from '@nestjs/authentication';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module.js';
import { alicePaid, aliceShipped, bobPaid } from '../src/orders/demo-orders.js';

describe('Orders (e2e)', () => {
  let app: INestApplication;

  const signIn = async (email: string) => {
    const { body } = await request(app.getHttpServer())
      .post('/auth/token')
      .send({ email, password: 'catnip4all' })
      .expect(200);
    return `Bearer ${body.accessToken}`;
  };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      // scrypt is slow on purpose; the tests don't need it to be.
      .overrideProvider(PasswordHasher)
      .useValue(new PasswordHasher({ logN: 11 }))
      .compile();
    app = moduleRef.createNestApplication();
    await app.listen(0, '127.0.0.1');
  });

  afterAll(() => app.close());

  it('asks guests to sign in', async () => {
    await request(app.getHttpServer()).get('/orders').expect(401);
  });

  it('shows customers only their own orders', async () => {
    const alice = await signIn('alice@example.com');
    const { body } = await request(app.getHttpServer())
      .get('/orders')
      .set('Authorization', alice)
      .expect(200);
    expect(body.map((order: { id: string }) => order.id)).toEqual([alicePaid.id, aliceShipped.id]);

    await request(app.getHttpServer()).get(`/orders/${bobPaid.id}`).set('Authorization', alice).expect(403);
  });

  it('lets staff refund a paid order once, within their limit', async () => {
    const sam = await signIn('sam@example.com');
    const refund = (id: string) =>
      request(app.getHttpServer()).post(`/orders/${id}/refund`).set('Authorization', sam);

    await refund(alicePaid.id).expect(200);
    await refund(alicePaid.id).expect(403); // already refunded
    await refund(aliceShipped.id).expect(403); // shipped
    await refund(bobPaid.id).expect(403); // over Sam's limit
  });
});
```

Policy adalah class biasa, sehingga aturannya mudah diuji secara unit tanpa Nest. Instansiasi policy sendiri dan kendalikan dependensinya; akun demo dan pesanan juga berfungsi sebagai fixture:

```typescript
@@filename(src/orders/order.policy.spec)
import { vi } from 'vitest';
import { alice, sam } from '../users/demo-users.js';
import { alicePaid, bobPaid } from './demo-orders.js';
import { OrderPolicy } from './order.policy.js';
import { RefundLimitsService } from './refund-limits.service.js';

describe('OrderPolicy', () => {
  // No Nest here: a policy is a class, so construct it yourself.
  const refundLimits = new RefundLimitsService();
  const policy = new OrderPolicy(refundLimits);

  it('shows customers only their own orders', () => {
    expect(policy.view(alice, alicePaid)).toBe(true);
    expect(policy.view(alice, bobPaid)).toBe(false);
    expect(policy.view(sam, bobPaid)).toBe(true);
  });

  it('lets staff refund paid orders up to their limit', async () => {
    vi.spyOn(refundLimits, 'maxRefundFor').mockResolvedValue(5000);

    expect(await policy.refund(sam, { ...alicePaid, total: 5000 })).toBe(true);
    expect(await policy.refund(sam, { ...alicePaid, total: 5001 })).toBe(false);
    expect(await policy.refund(alice, alicePaid)).toBe(false);
  });

  it('refuses refunds on orders that are not paid', async () => {
    for (const status of ['pending', 'shipped', 'refunded'] as const) {
      expect(await policy.refund(sam, { ...alicePaid, status })).toBe(false);
    }
  });
});
```

Memanggil ability secara langsung akan melewati `before()`. Hook tersebut hanyalah method biasa, jadi uji dengan cara yang sama, misalnya `expect(new ProductPolicy().before(ada)).toBe(true)`. Untuk menguji hook dan ability bersama-sama, gunakan `AuthorizationService`, dan untuk menguji pemetaan 401/403 juga, gunakan HTTP, seperti yang dilakukan pengujian end-to-end.

Pengujian service berada di antaranya: menggunakan policy asli dan `AuthorizationModule`, tanpa HTTP atau login. Di luar handler, penolakan tetap berupa `AuthorizationError`:

```typescript
@@filename(src/orders/orders.service.spec)
import { Test } from '@nestjs/testing';
import { AuthorizationError, AuthorizationModule } from '@nestjs/authorization';
import { alice, sam } from '../users/demo-users.js';
import { alicePaid, bobPaid } from './demo-orders.js';
import { OrderPolicy } from './order.policy.js';
import { OrdersService } from './orders.service.js';
import { RefundLimitsService } from './refund-limits.service.js';

describe('OrdersService', () => {
  let orders: OrdersService;

  beforeEach(async () => {
    // The real policy and module, no HTTP and no sign-in.
    const moduleRef = await Test.createTestingModule({
      imports: [AuthorizationModule.forRoot()],
      providers: [OrdersService, OrderPolicy, RefundLimitsService],
    }).compile();
    orders = moduleRef.get(OrdersService);
  });

  it("keeps Bob's order from Alice", async () => {
    await expect(orders.findOne(alice, bobPaid.id)).rejects.toThrow(AuthorizationError);
  });

  it('refunds within the limit only', async () => {
    await expect(orders.refund(sam, bobPaid.id)).rejects.toMatchObject({ reason: 'forbidden', ability: 'refund' });
    expect((await orders.refund(sam, alicePaid.id)).status).toBe('refunded');
  });
});
```

Untuk mengganti policy dalam pengujian yang lebih besar, timpa seperti provider mana pun, misalnya `.overrideProvider(OrderPolicy).useValue(...)`: setiap pemeriksaan, pada route maupun di dalam service, dijalankan terhadap penggantinya.

#### Daftar periksa produksi

- **Pertahankan autentikasi di depan otorisasi.** Dengan `AuthenticationModule`, urutan impor yang salah akan menghentikan aplikasi saat startup. Dengan autentikasi guard lain, hal itu hanya mencatat error, jadi pastikan pengujian end-to-end login dan memanggil route `@Can()`. Dua pendaftaran selalu berjalan setelah authorization guard, apa pun urutan impornya: `APP_GUARD` request-scoped (pemeriksaan startup akan menyebutkannya) dan `app.useGlobalGuards()` (tidak terdeteksi). Daftarkan autentikasi sebagai singleton `APP_GUARD`.
- **Tinjau setiap `@Can.Anyone()`.** Guard menolak handler yang tidak mendeklarasikan pemeriksaan, dan mencatat masing-masing saat startup, sehingga `@Can()` yang terlupakan akan menutup route. `@Can.Anyone()` membukanya untuk siapa saja yang diloloskan autentikasi: pastikan service-nya melakukan otorisasi, atau bahwa route tersebut tidak memerlukan izin. Pemeriksaan terhadap id di URL dapat diletakkan pada route, dengan argumen ketiga `@Can()`, di mana penyuntingan handler di kemudian hari tidak dapat menghapusnya.
- **Hubungkan microservice dengan `inheritAppConfig: true`.** Pada aplikasi hybrid, Nest menjalankan global guard dan interceptor aplikasi pada message handler hanya ketika `connectMicroservice()` menerima opsi tersebut. Tanpanya, `@Can()` pada message handler tidak ditegakkan, dan penolakan dari `authorize()` sampai ke klien sebagai internal error alih-alih 401 atau 403.
- **Letakkan pemeriksaan record di dalam service**, setelah memuat record, agar controller, resolver, dan queue worker membagikannya.
- **Jangan lakukan cache response berdasarkan URL pada route yang memeriksa record.** Cache seperti `CacheInterceptor` milik Nest menjawab sebelum handler berjalan, sehingga akan menyajikan pesanan Bob kepada Alice tanpa bertanya pada `OrderPolicy`. Lakukan cache di bawah pemeriksaan, atau per pengguna.
- **Filter daftar di dalam query** dengan pertanyaan yang dapat digunakan query, seperti `viewAll`, alih-alih memuat setiap baris dan memeriksa satu per satu.
- **Periksa ulang state saat Anda menulis.** Otorisasi membaca pesanan sebelum refund, dan dua request yang bersamaan dapat sama-sama melihat `paid`. Buat penulisan menjadi kondisional (perbarui status hanya jika masih `paid`), dan kirimkan idempotency key ke penyedia pembayaran, agar percobaan ulang tidak pernah me-refund dua kali.
- **Pilih antara 403 dan 404** untuk record yang keberadaannya bersifat sensitif, seperti pesanan pelanggan lain ketika ID berurutan.
- **Jaga agar policy tetap stateless.** Policy adalah singleton yang digunakan bersama oleh semua request.
- **Perhatikan biaya penanda `can()`.** Setiap penanda menjalankan ability sekali per baris, termasuk pekerjaan async apa pun. Lakukan cache pada pencarian yang lambat seperti batas refund, atau muat sekali per request.
- **Muat secret dari konfigurasi.** Baca secret JWT (setidaknya 32 byte) dari secret manager atau `ConfigService`, bukan dari kode.
- **Periksa dengan `can()` di dalam guard dan middleware Anda sendiri.** Keduanya berjalan sebelum handler mana pun, sehingga `AuthorizationError` yang dilempar di sana tidak diubah menjadi 401 atau 403. Error tersebut akan menjadi 500.
- **Audit penolakan.** Response tidak menyebutkan pemeriksaan mana yang menolak pemanggil. Berlanggananlah ke `AuthorizationEvents` untuk mencatat policy, ability, dan ID pengguna untuk setiap penolakan. Setiap event membawa pengguna dan record sebagaimana dilihat oleh policy, jadi catat hanya field yang Anda perlukan alih-alih seluruh event.

#### Referensi

##### Opsi module

`AuthorizationModule.forRoot()` menerima opsi-opsi ini. `forRootAsync()` menerima `policies`, `imports`, `globalGuard`, dan `isGlobal` di level teratas, di sebelah `useFactory`, dan factory-nya mengembalikan `getUser`.

| Opsi | Default | Deskripsi |
| --- | --- | --- |
| `getUser` | `defaultGetUser` | Fungsi yang menerima `ExecutionContext` dan mengembalikan pengguna saat ini, atau promise dari pengguna tersebut. Lihat [Daftarkan module otorisasi](/security/authorization#daftarkan-module-otorisasi). |
| `policies` | tidak ada | Policy yang akan didaftarkan di module otorisasi itu sendiri. Provider `@Policy()` dari module mana pun akan ditemukan tanpa perlu didaftarkan. |
| `imports` | tidak ada | Module yang provider ekspornya di-inject oleh `policies`. |
| `globalGuard` | `true` | Mendaftarkan `AuthorizationGuard` sebagai guard global. Dengan `false`, terapkan dengan `@UseGuards()` setelah guard autentikasi Anda. |
| `isGlobal` | `true` | Mendaftarkan module secara global. |

`defaultGetUser` membaca pengguna dari tempat-tempat berikut. `null`, `undefined`, dan `false` semuanya berarti tamu.

| Konteks | Sumber |
| --- | --- |
| HTTP | `request.user` |
| GraphQL | autentikasi pengguna yang dicatat untuk operasi ini, selain itu `req.user` pada konteks GraphQL |
| WebSockets | autentikasi pengguna yang dicatat untuk pesan ini, selain itu `client.user`, lalu `client.data.user` |
| Microservices | `user` pada konteks transport, tidak pernah payload pesan |

Klien WebSocket adalah koneksi, bukan pesan, dan melalui `graphql-ws`, `req` pada konteks GraphQL adalah upgrade request dari socket yang digunakan bersama oleh setiap operasi pada socket tersebut. Jadi `client.user` dan `req.user` menyimpan pesan atau operasi mana pun yang terakhir kali terautentikasi. `@nestjs/authentication` juga meninggalkan fungsi pada klien dan pada `req`, di bawah `Symbol.for('nestjs.authentication.userOf')`, yang menerima `ExecutionContext` dan menjawab dengan pengguna dari pesan atau operasi tersebut: `null` untuk yang anonim, seperti setiap yang menggunakan `@Public()`, atau `undefined` ketika tidak memiliki jawaban. `defaultGetUser` menanyakannya terlebih dahulu. Oleh karena itu, pesan atau operasi `@Public()` adalah tamu bagi `@Can()`, bahkan pada socket yang handshake-nya sudah masuk, dan sesi yang dicabut oleh sign-out di semua tempat tidak lagi dihitung. `getUser` buatan Anda sendiri yang membaca `client.user` atau `req.user` pada transport ini justru melihat pengguna terakhir socket tersebut; package autentikasi lain dapat meninggalkan fungsi yang sama untuk ditanyakan.

##### Apa yang dideklarasikan sebuah route

Guard memutuskan berdasarkan apa yang dideklarasikan oleh handler dan class-nya:

| Deklarasi | Guard |
| --- | --- |
| `@Can()` | Menjalankan setiap persyaratan pada class, lalu pada method. Semuanya harus lulus. |
| `@Can.Anyone()` | Meloloskan siapa pun yang diloloskan oleh autentikasi. |
| `@Public()` dari `@nestjs/authentication` (0.1.0 atau lebih baru) | Sama seperti `@Can.Anyone()`. |
| Tidak ada | Menolak: 403 untuk pengguna, 401 untuk tamu. Log startup menyebutkan nama handler. |

Pada sebuah method, `@Can.Anyone()` atau `@Public()` mencabut `@Can()` milik class, sebagaimana `@Public()` mencabut autentikasi milik class. `@Can()` pada method itu sendiri tetap berlaku, sehingga method `@Public()` dengan `@Can()` tetap menjalankan pemeriksaan untuk tamu. Pada sebuah class, tidak satu pun yang mencabut `@Can()` milik method. Method yang dikembalikan ke bawah autentikasi oleh `@Authenticate()` di dalam class `@Public()` tidaklah publik, dan memerlukan deklarasinya sendiri.

Di mana Nest tidak menjalankan guard global, tidak ada yang ditolak: pada field resolver GraphQL kecuali `fieldResolverEnhancers` menyertakan `'guards'`, dan pada message handler dari aplikasi hybrid yang terhubung tanpa `inheritAppConfig: true`. Dengan enhancer tersebut, setiap `@ResolveField()` juga memerlukan deklarasi. Deklarasi tingkat class akan mencakupnya.

##### Event

`AuthorizationEvents` mengekspos setiap penolakan pada observable `events$` miliknya, dan memublikasikannya pada diagnostics channel. `can()` yang menghasilkan `false` bukanlah penolakan dan tidak memancarkan apa pun.

| Tipe event | Channel | Kapan |
| --- | --- | --- |
| `denied` | `nestjs:authorization:denied` | `@Can()` atau `authorize()` menolak pemanggil |

Payload `AuthorizationDeniedEvent` memiliki field-field berikut:

- `type`: `'denied'`.
- `policy` dan `ability`: nama class policy dan ability yang menolak, seperti `OrderPolicy` dan `refund`. Keduanya bernilai `null` ketika guard menolak handler yang tidak mendeklarasikan pemeriksaan.
- `reason`: `'unauthenticated'` untuk tamu, `'forbidden'` untuk pengguna yang sudah masuk.
- `user`: pengguna yang dilihat oleh policy, `null` untuk tamu.
- `args`: argumen ability setelah pengguna, seperti record. Untuk `@Can()`, apa yang dibaca oleh argumen ketiganya, atau kosong jika tidak ada.
- `handler`: handler yang dijaga oleh `@Can()`, seperti `ProductsController.create`. Tidak ada untuk `authorize()`.

##### Error

`authorize()` melempar `AuthorizationError` dengan `reason`, `status`, `policy`, dan `ability`. Penolakan guard terhadap handler yang tidak mendeklarasikan pemeriksaan membawa error yang sama, dengan `policy` dan `ability` bernilai `null`. Ketika keluar dari handler, atau ketika `@Can()` menolak, pemanggil menerima error milik transport itu sendiri, yang body-nya tidak pernah menyebutkan nama policy atau ability. Lihat [Membedakan tamu dari pengguna yang dilarang, dan mengekspos izin](/security/authorization#bedakan-tamu-dari-pengguna-yang-dilarang-dan-ekspos-izin).

| `reason` | `status` | HTTP | GraphQL `extensions.code` | WebSockets dan microservices |
| --- | --- | --- | --- | --- |
| `unauthenticated` | 401 | `UnauthorizedException` | `UNAUTHENTICATED` | `WsException` atau `RpcException` dengan `statusCode: 401` |
| `forbidden` | 403 | `ForbiddenException` | `FORBIDDEN` | `WsException` atau `RpcException` dengan `statusCode: 403` |

Melalui `graphql-ws`, klien menerima pesan error-nya, `Unauthorized` atau `Forbidden`, tanpa `extensions.code`: driver Apollo menambahkan kode tersebut di pemformatan error-nya, yang tidak berjalan pada transport tersebut.

`AuthorizationError` yang dilempar di luar handler, seperti di dalam guard atau middleware Anda sendiri, tidak dipetakan dan menjadi 500.
