### Membangun CRUD REST API dengan Node.js dan MongoDB

Bangun CRUD REST API dengan Node.js dan MongoDB menggunakan TypeScript, bersama NestJS dan Mongoose: input yang tervalidasi, paginasi, dan pembaruan yang tidak pernah hilang.

API ini mengelola katalog produk: membuat produk, menampilkan daftar katalog halaman demi halaman, membaca satu produk, mengubah beberapa field-nya, dan menghapusnya. Sebagian besar bagiannya singkat. Tutorial ini berfokus pada bagian-bagian yang biasanya bermasalah: id yang tidak valid yang berubah menjadi 500, SKU duplikat yang menyebabkan hal sama, operator query yang disusupkan ke dalam filter, daftar yang mengulang atau melewatkan produk antarhalaman, dan dua orang yang mengedit produk yang sama secara bersamaan lalu saling menimpa.

Pada akhirnya, API ini akan:

- Menyimpan produk di MongoDB melalui [`@nestjs/mongoose`](/data/mongodb), dengan `id` alih-alih `_id` dan `__v` di setiap response.
- Memvalidasi setiap request body, query string, dan parameter route dengan schema [Zod](https://zod.dev/), yang juga menolak operator query seperti `$gt` di mana pun nilai diharapkan.
- Merespons 400 untuk ObjectId yang tidak valid, 404 untuk yang tidak dikenal, dan 409 untuk SKU duplikat.
- Memperbarui hanya field yang dikirim oleh request, dan menolak pembaruan yang dibuat dari salinan lama, dengan nomor versi.
- Melakukan paginasi katalog dengan cursor, difilter berdasarkan kategori, harga, dan stok, dalam salah satu urutan yang memiliki index.
- Menolak untuk dijalankan saat konfigurasinya tidak valid, atau saat unique index yang diandalkannya tidak ada atau tidak dapat dibuat.
- Mengirim header keamanan, menerima request browser hanya dari origin yang Anda daftarkan, mendeskripsikan dirinya dalam dokumen OpenAPI, menjawab health check, dan menulis log JSON di production.
- Membuktikan jaminan konkurensi melalui pengujian terhadap server MongoDB sungguhan.

Berikut adalah endpoint-endpointnya, dan bagian yang menambahkan masing-masing:

| Endpoint | Bagian |
| --- | --- |
| `POST /products`, `GET /products/:id`, `PATCH /products/:id`, `DELETE /products/:id` | [Bangun endpoint CRUD](/tutorials/mongodb-crud-api#bangun-endpoint-crud) |
| `GET /products` | [Paginasi, filter, dan urutkan daftar](/tutorials/mongodb-crud-api#lakukan-paginasi-filter-dan-pengurutan-daftar) |
| `GET /health/live`, `GET /health/ready` | [Tambahkan health check](/tutorials/mongodb-crud-api#tambahkan-health-check) |
| `GET /docs` | [Rakit aplikasi](/tutorials/mongodb-crud-api#susun-aplikasi) |

> info **Petunjuk** Aplikasi yang sudah jadi tersedia di GitHub sebagai [nestjs/example-mongodb-crud-api](https://github.com/nestjs/example-mongodb-crud-api), lengkap dengan pengujian dan workflow CI-nya.

Anda memerlukan Node.js 22 atau yang lebih baru, serta Docker untuk menjalankan MongoDB secara lokal. API ini tidak memiliki proses masuk (sign-in), agar bagian MongoDB tetap menjadi fokus; [Langkah selanjutnya](/tutorials/mongodb-crud-api#langkah-selanjutnya) menautkan tutorial yang menambahkannya.

#### Buat proyek

Buat proyek menggunakan [Nest CLI](/cli/overview). `--minimal` menghasilkan aplikasi yang kodenya hanya satu berkas, yang akan digantikan oleh tutorial ini. Perintah ini juga menginstal [NestJS Observe SDK](/observability/sdk), `@nestjs/observe`, dan menghubungkannya ke dalam berkas tersebut; berkas-berkas aplikasi itu sendiri tetap mempertahankannya:

```bash
$ npm i -g @nestjs/cli
$ nest new products-api --minimal
$ cd products-api
```

Instal [Node adapter](/http/performance#node-adapter), yang menjalankan Nest langsung di atas `node:http`, Zod, [`@nestjs/config`](/application/configuration), Mongoose dengan [`@nestjs/mongoose`](/data/mongodb), serta package untuk dokumen OpenAPI dan health check. Express adapter yang diinstal oleh CLI tidak lagi diperlukan:

```bash
$ npm uninstall @nestjs/platform-express @types/express
$ npm i --save @nestjs/platform-node zod @nestjs/config @nestjs/mongoose mongoose @nestjs/swagger @nestjs/terminus
$ npm i --save-dev @nestjs/testing vitest vite
```

Jalankan MongoDB di dalam container:

```bash
$ docker run -d --name catalog-db -p 27017:27017 mongo:8
```

Tambahkan URI-nya ke dalam berkas `.env` di direktori root proyek. `ConfigModule` memuat berkas tersebut saat startup:

```bash
MONGODB_URI=mongodb://localhost:27017/catalog
```

Konfigurasinya berupa schema Zod. `ConfigModule` memvalidasi environment terhadap schema tersebut saat startup, dan aplikasi menolak untuk dijalankan jika ada variabel yang hilang atau tidak valid:

```typescript
@@filename(src/config)
import { z } from 'zod';

export const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().default(3000),
  // Not z.url(): a replica set's URI lists several hosts, which isn't a valid URL.
  MONGODB_URI: z.string().regex(/^mongodb(\+srv)?:\/\/.+/, 'Expected a mongodb:// or mongodb+srv:// URI'),
  // The browser origins allowed to call the API, comma-separated. None by default.
  CORS_ORIGINS: z
    .string()
    .default('')
    .transform((value) => value.split(',').map((origin) => origin.trim()).filter(Boolean))
    .pipe(z.array(z.url())),
});

export type Env = z.infer<typeof envSchema>;
```

`MONGODB_URI` tidak diperiksa menggunakan `z.url()`: connection string milik replica set mencantumkan host-hostnya dengan pemisah koma, seperti `mongodb://db1:27017,db2:27017/catalog`, yang ditolak oleh `z.url()`.

Aplikasi akan memiliki berkas-berkas berikut:

<div class="file-tree">
  <div class="item">src</div>
  <div class="children">
    <div class="item">common</div>
    <div class="children">
      <div class="item">duplicate-key.filter.ts</div>
    </div>
    <div class="item">health</div>
    <div class="children">
      <div class="item">health.controller.ts</div>
      <div class="item">health.module.ts</div>
    </div>
    <div class="item">products</div>
    <div class="children">
      <div class="item">product.schema.ts</div>
      <div class="item">products.controller.ts</div>
      <div class="item">products.module.ts</div>
      <div class="item">products.schemas.ts</div>
      <div class="item">products.service.ts</div>
    </div>
    <div class="item">app.module.ts</div>
    <div class="item">config.ts</div>
    <div class="item">create-indexes.ts</div>
    <div class="item">main.ts</div>
  </div>
</div>

#### Memodelkan produk dengan Mongoose

Dengan Mongoose, sebuah schema mendeskripsikan dokumen-dokumen dalam suatu collection, dan sebuah model membaca serta menulisnya. `@nestjs/mongoose` membangun schema dari sebuah class dengan decorator (lihat [Injeksi model](/data/mongodb#model-injection)):

```typescript
@@filename(src/products/product.schema)
import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import type { HydratedDocument } from 'mongoose';

@Schema({
  timestamps: true, // createdAt and updatedAt, set by Mongoose on every write
  versionKey: false, // no __v: `version` below is the one clients see
  toJSON: {
    virtuals: true, // adds `id`, the ObjectId as a string
    transform: (_doc, ret: Record<string, unknown>) => {
      delete ret._id;
      return ret;
    },
  },
})
export class Product {
  @Prop({ required: true })
  sku: string;

  @Prop({ required: true })
  name: string;

  @Prop({ default: '' })
  description: string;

  @Prop({ required: true })
  category: string;

  // Money in integer cents: no floating-point rounding.
  @Prop({ required: true, min: 1 })
  price: number;

  @Prop({ required: true, min: 0 })
  stock: number;

  // Incremented by every update; a client sends back the one it read.
  @Prop({ required: true, default: 1 })
  version: number;

  createdAt: Date;
  updatedAt: Date;
}

export type ProductDocument = HydratedDocument<Product>;

export const ProductSchema = SchemaFactory.createForClass(Product);

// Two products can't share a SKU, however many requests race to create one.
ProductSchema.index({ sku: 1 }, { unique: true });
// One index per filter and sort the list allows, with _id last as the tiebreaker.
ProductSchema.index({ createdAt: -1, _id: -1 });
ProductSchema.index({ price: 1, _id: 1 });
ProductSchema.index({ category: 1, createdAt: -1, _id: -1 });
ProductSchema.index({ category: 1, price: 1, _id: 1 });
```

- **`id`, bukan `_id`.** Opsi `toJSON` menambahkan virtual `id`, yaitu ObjectId sebagai string 24 karakter, dan menghapus `_id`. Nest menserialisasi dokumen yang dikembalikan dengan `JSON.stringify()`, yang memanggil `toJSON()`, sehingga setiap response yang berisi produk memiliki `id`.
- **Tanpa `__v`.** Version key bawaan Mongoose hanya berubah di dalam `save()`, dan secara default hanya saat array berubah. API membutuhkan versi yang berubah pada setiap pembaruan, dalam pernyataan yang sama, sehingga API menyimpan field `version` sendiri dan menonaktifkan `__v`.
- **Harga berupa integer, dalam sen.** `19.99` tidak dapat disimpan secara presisi sebagai bilangan floating-point; `1999` bisa.
- **Index dideklarasikan di dalam schema.** Unique index pada `sku` inilah yang membuat SKU duplikat menjadi mustahil: pemeriksaan di dalam kode Anda tidak cukup, karena dua request dapat sama-sama memeriksa sebelum salah satunya menulis. Empat index lainnya melayani [daftar](/tutorials/mongodb-crud-api#lakukan-paginasi-filter-dan-pengurutan-daftar). Mongoose membangunnya saat aplikasi dimulai, kecuali opsi `autoIndex` dinonaktifkan, sebagaimana yang diinginkan di production (lihat [Buat index di production](/tutorials/mongodb-crud-api#buat-indeks-di-produksi)).

#### Memvalidasi request dengan Zod

Setiap nilai yang datang dari client melewati sebuah schema sebelum mencapai Mongoose. Schema request-nya:

```typescript
@@filename(src/products/products.schemas)
import { z } from 'zod';

// 24 hex characters: anything else would make Mongoose throw a CastError, a 500.
export const objectId = z.string().regex(/^[0-9a-f]{24}$/, 'Invalid ObjectId');

// Upper-cased, so `kb-001` and `KB-001` are the same SKU to the unique index.
const sku = z
  .string()
  .trim()
  .regex(/^[A-Za-z0-9-]{3,32}$/, 'Expected 3 to 32 letters, digits or dashes')
  .toUpperCase();
const name = z.string().trim().min(1).max(200);
const description = z.string().max(5_000);
const category = z.string().trim().toLowerCase().min(1).max(50);
// In cents: 1999 is 19.99.
const price = z.number().int().positive().max(10_000_000);
const stock = z.number().int().min(0);

export const createProductSchema = z.object({
  sku,
  name,
  description: description.default(''),
  category,
  price,
  stock,
});
export type CreateProductDto = z.infer<typeof createProductSchema>;

// Every field optional, none nullable, plus the version the client read.
// Built from the field schemas: createProductSchema.partial() would keep
// the description's default, and clear it on every update.
export const updateProductSchema = z
  .object({ sku, name, description, category, price, stock })
  .partial()
  .extend({ version: z.number().int().positive() })
  .refine((dto) => Object.keys(dto).length > 1, 'Nothing to update');
export type UpdateProductDto = z.infer<typeof updateProductSchema>;
```

`StandardSchemaValidationPipe`, yang nantinya didaftarkan secara global, memvalidasi setiap parameter yang mendeklarasikan `schema`, dan meneruskan keluaran schema ke handler: string yang sudah di-trim, SKU huruf besar, kategori huruf kecil, serta nilai default deskripsi. Tipe hasil inferensi setiap schema menjadi tipe parameter, sehingga tidak ada class DTO (lihat [Validasi berbasis schema](/application/validation#validasi-berbasis-schema)).

##### Memvalidasi ObjectId MongoDB

Mongoose mengonversi id pada route menjadi ObjectId saat membangun query, dan jika string tersebut bukan ObjectId, ia melempar `CastError`, yang sampai ke client sebagai 500 Internal Server Error: pesan tersebut menyatakan server bermasalah, padahal sebenarnya request-nya yang bermasalah. Schema `objectId` menjawab 400 Bad Request sebagai gantinya, sebelum query apa pun dijalankan. Id yang valid namun tidak cocok dengan produk mana pun akan menghasilkan 404 Not Found: request-nya baik-baik saja, produknya saja yang tidak ada.

> info **Petunjuk** `@nestjs/mongoose` juga mengekspor `ParseObjectIdPipe` dan `IsObjectIdPipe`, yang juga menjawab 400 untuk id yang tidak valid. Penggunaan schema menjaga setiap parameter tetap menggunakan mekanisme yang sama, serta mendokumentasikan pola id di dalam dokumen OpenAPI.

##### Menolak injeksi operator NoSQL

Query MongoDB berbentuk objek, dan body JSON dapat membawa objek. Jika `version` pada body sampai ke filter pembaruan apa adanya, client dapat mengirimkan ini:

```json
{ "stock": 0, "version": { "$gte": 0 } }
```

Filter tersebut akan cocok dengan versi apa pun, dan pemeriksaan yang mencegah [pembaruan yang hilang](/tutorials/mongodb-crud-api#cegah-lost-update-dengan-versi) akan meloloskan penulisan dari data lama. Schema adalah pertahanannya: `version` harus berupa angka dan `name` berupa string, sehingga objek yang berada di posisi nilai akan menghasilkan 400 sebelum query apa pun dibangun. Property yang tidak dikenal, seperti `$where` di tingkat atas, akan dihapus oleh `z.object()` (lihat [Property yang tidak dikenal](/application/validation#property-yang-tidak-dikenal)). Dan service membangun sendiri setiap filter, field demi field, dari nilai yang sudah tervalidasi: ia tidak pernah menyerahkan objek request body atau query langsung ke Mongoose.

> info **Petunjuk** Opsi `sanitizeFilter` milik Mongoose adalah lini pertahanan kedua: ia membungkus setiap objek dengan key `$` yang muncul di dalam filter ke dalam `$eq`, sehingga cocok secara literal. Operator milik Anda sendiri kemudian perlu ditandai dengan `mongoose.trusted()`. Karena setiap nilai sudah divalidasi oleh schema, tutorial ini tidak membutuhkannya.

#### Bangun endpoint CRUD

Service melakukan operasi baca dan tulis, dengan model yang di-inject oleh `@InjectModel()`:

```typescript
@@filename(src/products/products.service)
import { ConflictException, Injectable, NotFoundException, type OnModuleInit } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import type { Model } from 'mongoose';
import { Product, type ProductDocument } from './product.schema.js';
import type { CreateProductDto, UpdateProductDto } from './products.schemas.js';

@Injectable()
export class ProductsService implements OnModuleInit {
  constructor(@InjectModel(Product.name) private readonly productModel: Model<Product>) {}

  async onModuleInit() {
    // In development and tests, the model arrives with its indexes built (waitForModelInit in AppModule).
    // With autoIndex off (production), a release step builds them: refuse to start if it didn't.
    const { toCreate } = await this.productModel.diffIndexes();
    if (toCreate.length > 0) {
      throw new Error(`Missing indexes on products: ${JSON.stringify(toCreate)}. Run npm run db:indexes.`);
    }
  }

  create(dto: CreateProductDto): Promise<ProductDocument> {
    return this.productModel.create(dto);
  }

  async findOne(id: string): Promise<ProductDocument> {
    return (await this.productModel.findById(id)) ?? notFound();
  }

  async update(id: string, { version, ...changes }: UpdateProductDto): Promise<ProductDocument> {
    // One conditional statement: it matches only while the product is still at the
    // version the client read, and $set writes only the fields the client sent.
    const product = await this.productModel.findOneAndUpdate(
      { _id: id, version },
      { $set: changes, $inc: { version: 1 } },
      { returnDocument: 'after', runValidators: true },
    );
    if (product) {
      return product;
    }
    // Nothing matched: either there's no such product, or someone changed it first.
    if (!(await this.productModel.exists({ _id: id }))) {
      notFound();
    }
    throw new ConflictException(`Product has changed since version ${version}`, { errorCode: 'VERSION_CONFLICT' });
  }

  async remove(id: string): Promise<void> {
    const { deletedCount } = await this.productModel.deleteOne({ _id: id });
    if (deletedCount === 0) {
      notFound();
    }
  }

  // list() follows in the next section.
}

function notFound(): never {
  throw new NotFoundException('Product not found');
}
```

- **`onModuleInit()` memeriksa indeks.** `diffIndexes()` membandingkan indeks milik schema dengan indeks milik collection, dan aplikasi menolak untuk berjalan jika ada yang hilang. Hal ini penting di lingkungan produksi, tempat Mongoose tidak membangun indeks dan [langkah rilis](/tutorials/mongodb-crud-api#buat-indeks-di-produksi) yang melakukannya. Di lingkungan lain, Mongoose sudah membangunnya pada saat service dibuat, karena opsi `waitForModelInit` pada koneksi menunggu proses build tersebut selesai (lihat [Rakit aplikasi](/tutorials/mongodb-crud-api#susun-aplikasi)).
- **`findOne()` membalas 404** ketika `findById()` tidak menemukan apa pun. Id tersebut sudah divalidasi, jadi ini adalah kasus "valid tetapi tidak dikenal".
- **`remove()` memeriksa `deletedCount`**, dari pernyataan yang sama dengan yang melakukan penghapusan, alih-alih membaca produk terlebih dahulu.

##### Perbarui hanya field yang dikirim oleh klien

`update()` mengirim satu `findOneAndUpdate()` dengan `$set`. Zod mengabaikan field yang tidak dikirim klien, sehingga `$set` hanya menulis field yang dikirim dan bukan yang lain: `PATCH` yang mengubah harga akan membiarkan nama, deskripsi, dan stok tetap sebagaimana adanya, bagaimana pun nilai-nilai tersebut berubah sementara itu. Tiga hal akan merusak perilaku tersebut:

- **Menyimpan seluruh dokumen.** Membaca produk, menggabungkan body ke dalamnya, lalu memanggil `save()` atau `replaceOne()` akan menulis kembali setiap field yang dibaca, termasuk field yang telah diubah oleh request lain sejak saat itu.
- **Nilai default di dalam update schema.** `createProductSchema.partial()` akan mempertahankan `.default('')` milik `description`, dan mengosongkan deskripsi pada setiap `PATCH` yang tidak mengirimnya.
- **Objek bersarang di dalam `$set`.** `$set` mengganti seluruh nilai sebuah field: untuk objek `dimensions`, `PATCH` yang hanya berisi `width` akan menghapus `height`-nya. Atur satu property dari objek bersarang menggunakan path bertitik, `'dimensions.width'`.

Field bernilai `null` akan menghasilkan 400 alih-alih menyimpan `null`, begitu juga pembaruan yang tidak memiliki apa pun untuk diperbarui. `runValidators: true` membuat Mongoose menerapkan aturan milik schema itu sendiri, seperti `min: 0` pada `stock`, ke pembaruan juga; tanpanya, aturan tersebut hanya diperiksa pada `create()` dan `save()`.

##### Cegah lost update dengan versi

Ada dan Bob sama-sama membuka formulir edit keyboard pada versi 1. Ada mengubah harganya; semenit kemudian, Bob menyimpan salinan yang masih ia miliki. Tanpa versi, kedua request berhasil, dan jika formulir Bob mengirim setiap field, harga yang diubah Ada akan hilang. Oleh karena itu, setiap pembaruan menyebutkan versi asalnya. Filter pembaruan mencocokkan `_id` produk dan `version` yang dikirim klien, dan pernyataan yang sama menaikkan nilai `version`. MongoDB menerapkan filter dan pembaruan ke sebuah dokumen secara atomik, sehingga dari dua pembaruan yang dibuat dari versi 1, tepat satu yang menemukan produk pada versi 1. Satunya lagi tidak mengubah apa pun, dan service membalas 409 Conflict, yang memberi tahu klien untuk membaca produk kembali dan membiarkan pengguna memutuskan. Query kedua membedakan kasus tersebut dari produk yang tidak ada (404). Respons 409 membawa sebuah `errorCode`, sehingga klien dapat membedakannya dari SKU duplikat tanpa mem-parse pesan (lihat [Kode error yang dapat dibaca mesin](/exception-filters#kode-error-yang-dapat-dibaca-mesin)).

Ini adalah optimistic concurrency: tidak ada yang dikunci saat pengguna melihat sebuah formulir. Opsi schema `optimisticConcurrency` milik Mongoose melakukan hal yang sama hanya untuk `save()`, yang membaca dokumen lalu menulisnya dalam dua kali perjalanan bolak-balik; pembaruan bersyarat hanya membutuhkan satu kali. [Pengujian](/tutorials/mongodb-crud-api#uji-aplikasi) di bagian akhir mengirim sepuluh pembaruan dengan versi yang sama sekaligus, dan memeriksa bahwa tepat satu yang diterapkan.

#### Lakukan paginasi, filter, dan pengurutan daftar

`GET /products` mengembalikan satu halaman dari katalog, dengan ukuran halaman default dan batas maksimal, sehingga tidak ada request yang membaca seluruh collection. Sisa dari schema request:

```typescript
@@filename(src/products/products.schemas)
// ...

// The cursor is opaque to the client, but it's client input all the same: it's
// decoded and validated like the rest of the query, before it reaches a filter.
const cursor = z
  .base64url()
  .max(200)
  .transform((value, ctx) => {
    try {
      return JSON.parse(Buffer.from(value, 'base64url').toString('utf8')) as unknown;
    } catch {
      ctx.addIssue({ code: 'custom', message: 'Invalid cursor' });
      return z.NEVER;
    }
  })
  // The sort value (a price, or a creation time in milliseconds) and the _id of the page's last product.
  // Bounded: 1e300 is a number, but not a date MongoDB can compare with.
  .pipe(z.tuple([z.number().int().min(0).max(8.64e15), objectId]));

// Strict: an unknown or misspelled parameter is a 400, not an unfiltered list.
export const listProductsQuerySchema = z.strictObject({
  category: category.optional(),
  minPrice: z.coerce.number().int().min(0).optional(),
  maxPrice: z.coerce.number().int().min(0).optional(),
  inStock: z.stringbool().optional(),
  // Only the sorts that have an index: see the schema.
  sort: z.enum(['-createdAt', 'price', '-price']).default('-createdAt'),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  cursor: cursor.optional(),
});
export type ListProductsQuery = z.infer<typeof listProductsQuerySchema>;
```

Daftar ini melakukan paginasi dengan **cursor**, bukan dengan `page` dan `skip()`. `skip(n)` melewati `n` produk sebelum mengembalikan satu pun, sehingga halaman yang dalam menjadi lebih lambat, dan produk yang dibuat saat seseorang membaca halaman 1 akan menggeser setiap produk berikutnya, sehingga halaman 2 mengulang produk yang sama. Sebuah cursor menandai produk terakhir di halaman tersebut, dan halaman berikutnya dimulai setelahnya. Klien mengirimkan kembali `nextCursor` dari setiap halaman sebagai `cursor`, dan berhenti ketika nilainya `null`.

- **Pengurutan menggunakan whitelist.** Setiap pengurutan yang diizinkan memiliki indeks pada field-nya, dan satu indeks dengan `category` di depan untuk daftar yang difilter, sehingga MongoDB membaca satu halaman entri indeks seberapa pun dalamnya halaman tersebut. Pengurutan pada field lain akan membaca dan mengurutkan setiap produk yang cocok sebelum mengembalikan yang pertama. Untuk menambahkan pengurutan, tambahkan indeksnya terlebih dahulu.
- **Setiap pengurutan diakhiri dengan `_id`.** Banyak produk memiliki harga yang sama, dan tanpa pemecah seri urutannya tidak terdefinisi, sehingga sebuah halaman dapat mengulang atau melewatkan satu produk. `_id` bersifat unik, sehingga harga dan `_id` bersama-sama membentuk urutan total, dan cursor menyimpan keduanya.
- **Cursor adalah input dari klien.** Bentuknya adalah JSON yang di-encode dengan base64url, dan tidak ada yang mencegah klien mengirim cursor buatannya sendiri. Schema mendekode dan memvalidasinya, sehingga cursor yang dimodifikasi dengan objek operator di tempat harga seharusnya berada akan menghasilkan 400.
- **Query schema bersifat ketat.** `z.strictObject()` menolak parameter yang tidak dideklarasikan, sehingga salah ketik `?catgory=mice` menghasilkan 400 alih-alih katalog tanpa filter. Query parser milik adapter Node mempertahankan `?category[$ne]=x` sebagai parameter bernama `category[$ne]`, yang ditolak karena alasan yang sama; dengan parser yang membangun objek bersarang, seperti `qs`, nilainya akan menjadi sebuah objek, yang ditolak oleh schema string.

Method `list()` pada service mengubah query menjadi filter dan pengurutan:

```typescript
@@filename(src/products/products.service)
import type { Model, QueryFilter } from 'mongoose';
import { Product, type ProductDocument } from './product.schema.js';
import type { CreateProductDto, ListProductsQuery, UpdateProductDto } from './products.schemas.js';

export interface ProductPage {
  items: ProductDocument[];
  /** Pass it back as `cursor` for the next page; `null` on the last one. */
  nextCursor: string | null;
}

// Each sort orders by _id last, so products with the same price keep a fixed order.
const sorts = {
  '-createdAt': { field: 'createdAt', direction: -1 },
  price: { field: 'price', direction: 1 },
  '-price': { field: 'price', direction: -1 },
} as const satisfies Record<ListProductsQuery['sort'], unknown>;

@Injectable()
export class ProductsService implements OnModuleInit {
  // ...

  async list({ category, minPrice, maxPrice, inStock, sort, limit, cursor }: ListProductsQuery): Promise<ProductPage> {
    const { field, direction } = sorts[sort];
    // Built field by field from validated values: no request object is ever spread into a filter.
    const filter: QueryFilter<Product> = {};
    if (category !== undefined) {
      filter.category = category;
    }
    if (minPrice !== undefined || maxPrice !== undefined) {
      filter.price = { $gte: minPrice ?? 0, $lte: maxPrice ?? Number.MAX_SAFE_INTEGER };
    }
    if (inStock !== undefined) {
      filter.stock = inStock ? { $gt: 0 } : 0;
    }
    if (cursor) {
      // The products after the cursor in sort order: a later sort value, or the same one and a later _id.
      const [lastValue, lastId] = cursor;
      const value = field === 'createdAt' ? new Date(lastValue) : lastValue;
      const after = direction === 1 ? '$gt' : '$lt';
      filter.$and = [
        { [field]: { [direction === 1 ? '$gte' : '$lte']: value } },
        { $or: [{ [field]: { [after]: value } }, { _id: { [after]: lastId } }] },
      ];
    }

    // One more than a page: if it comes back, there's a next page.
    const found = await this.productModel
      .find(filter)
      .sort({ [field]: direction, _id: direction })
      .limit(limit + 1);
    const items = found.slice(0, limit);
    const last = items.at(-1);
    const nextCursor =
      found.length > limit && last
        ? Buffer.from(JSON.stringify([+last[field], last.id])).toString('base64url')
        : null;
    return { items, nextCursor };
  }
}
```

Untuk `sort=-price`, kondisi cursor berbunyi "harga yang lebih rendah, atau harga yang sama dan `_id` yang lebih rendah". Operator `$lte` luar pada harga memungkinkan MongoDB memulai pemindaian indeksnya di cursor. `explain()` pada halaman berikutnya dari `?category=mice&sort=-price&limit=5` menunjukkan indeks `category_1_price_1__id_1`, tanpa tahap `SORT`, dan 6 dokumen diperiksa: satu halaman tersebut, ditambah satu produk ekstra yang memberi tahu `list()` bahwa ada halaman berikutnya.

Controller memetakan kelima route ke service, dengan schema pada masing-masing parameternya:

```typescript
@@filename(src/products/products.controller)
import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Query } from '@nestjs/common';
import {
  createProductSchema,
  listProductsQuerySchema,
  objectId,
  updateProductSchema,
  type CreateProductDto,
  type ListProductsQuery,
  type UpdateProductDto,
} from './products.schemas.js';
import { ProductsService } from './products.service.js';

const productId = { schema: objectId };

@Controller('products')
export class ProductsController {
  constructor(private readonly productsService: ProductsService) {}

  @Get()
  list(@Query({ schema: listProductsQuerySchema }) query: ListProductsQuery) {
    return this.productsService.list(query);
  }

  @Get(':id')
  findOne(@Param('id', productId) id: string) {
    return this.productsService.findOne(id);
  }

  @Post()
  create(@Body({ schema: createProductSchema }) dto: CreateProductDto) {
    return this.productsService.create(dto);
  }

  @Patch(':id')
  update(@Param('id', productId) id: string, @Body({ schema: updateProductSchema }) dto: UpdateProductDto) {
    return this.productsService.update(id, dto);
  }

  @Delete(':id')
  @HttpCode(204)
  remove(@Param('id', productId) id: string) {
    return this.productsService.remove(id);
  }
}
```

`POST` membalas `201 Created` secara default, dan `DELETE` menetapkan `204 No Content`, karena tidak ada yang perlu dikembalikan. Module produk mendaftarkan model, controller, dan service:

```typescript
@@filename(src/products/products.module)
import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { Product, ProductSchema } from './product.schema.js';
import { ProductsController } from './products.controller.js';
import { ProductsService } from './products.service.js';

@Module({
  imports: [MongooseModule.forFeature([{ name: Product.name, schema: ProductSchema }])],
  controllers: [ProductsController],
  providers: [ProductsService],
})
export class ProductsModule {}
```

`MongooseModule.forFeature()` mendaftarkan model pada koneksi yang dibuka oleh `MongooseModule.forRootAsync()` di root module, dan membuatnya dapat di-inject dengan `@InjectModel(Product.name)`.

#### Balas 409 untuk kunci duplikat

Ketika operasi insert atau update akan membuat dua produk memiliki SKU yang sama, MongoDB menolaknya dengan `MongoServerError` yang memiliki `code` bernilai `11000`. Nest tidak mengenali error tersebut, sehingga klien mendapatkan 500, yang tidak memberikan informasi yang dapat ditindaklanjuti. Ini adalah konflik dengan data yang sudah ada, yaitu 409, dan sebuah [exception filter](/exception-filters#pewarisan) dapat menyatakannya untuk setiap collection sekaligus:

```typescript
@@filename(src/common/duplicate-key.filter)
import { ConflictException, Catch, type ArgumentsHost } from '@nestjs/common';
import { BaseExceptionFilter } from '@nestjs/core';
import { mongo } from 'mongoose';

const DUPLICATE_KEY = 11000;

/** A unique index refused the write: a 409 that names the field, rather than a 500. */
@Catch(mongo.MongoServerError)
export class DuplicateKeyFilter extends BaseExceptionFilter {
  catch(error: mongo.MongoServerError, host: ArgumentsHost) {
    if (error.code !== DUPLICATE_KEY) {
      // Any other database error is still a 500, and logged as one.
      return super.catch(error, host);
    }
    // keyValue holds the values the index refused, e.g. { sku: 'KB-001' }.
    const fields = Object.keys(error.keyValue ?? {});
    const message = `This ${fields.join(', ') || 'key'} is already taken`;
    super.catch(new ConflictException(message, { errorCode: 'DUPLICATE_KEY' }), host);
  }
}
```

- **Ia menangkap `MongoServerError` dari salinan driver milik Mongoose sendiri**, `mongo` dari `mongoose`, sehingga class-nya adalah yang dilemparkan oleh Mongoose.
- **Setiap error server lainnya diteruskan ke `BaseExceptionFilter`**, yang membalas 500 dan mencatatnya ke log, seperti tanpa filter. Filter yang membalas 409 untuk segala hal dari MongoDB akan menyembunyikan kegagalan yang sebenarnya.
- **Pesan menyebutkan nama field, bukan nilainya**, yang juga disimpan oleh `keyValue`: pesan yang menampilkan kembali nilai suatu hari nanti dapat menampilkan nilai yang seharusnya tidak ditampilkan.

Root module mendaftarkannya dengan `APP_FILTER`, di bagian berikutnya.

> info **Petunjuk** Pemeriksaan sebelum insert, seperti "apakah SKU ini sudah digunakan?", tidak menggantikan indeks. Dua request dapat sama-sama memeriksa sebelum salah satunya melakukan insert, dan kedua insert berhasil. Pengujian di bagian akhir mengirim sepuluh operasi create dengan SKU yang sama sekaligus: indeks hanya meloloskan satu.

#### Tambahkan health check

Platform container mengajukan dua pertanyaan: apakah prosesnya masih hidup, dan apakah ia dapat melayani request saat ini. [`@nestjs/terminus`](/reliability/terminus) menjawab keduanya, serta memiliki indikator untuk Mongoose yang melakukan ping ke koneksi yang dibuka oleh `@nestjs/mongoose` (lihat [Indikator database lainnya](/reliability/terminus#indikator-basis-data-lainnya)):

```typescript
@@filename(src/health/health.controller)
import { Controller, Get } from '@nestjs/common';
import { HealthCheck, HealthCheckService, MongooseHealthIndicator } from '@nestjs/terminus';

@Controller('health')
export class HealthController {
  constructor(
    private readonly health: HealthCheckService,
    private readonly mongoose: MongooseHealthIndicator,
  ) {}

  @Get('live')
  @HealthCheck()
  live() {
    return this.health.check([]);
  }

  @Get('ready')
  @HealthCheck()
  ready() {
    return this.health.check([() => this.mongoose.pingCheck('mongodb').withTimeout('1s')]);
  }
}
```

Module health mengimpor Terminus, yang menyediakan `HealthCheckService` dan `MongooseHealthIndicator`:

```typescript
@@filename(src/health/health.module)
import { Module } from '@nestjs/common';
import { TerminusModule } from '@nestjs/terminus';
import { HealthController } from './health.controller.js';

@Module({
  imports: [TerminusModule],
  controllers: [HealthController],
})
export class HealthModule {}
```

Pemeriksaan liveness tidak memeriksa database: restart tidak akan memperbaikinya. Pemeriksaan readiness gagal ketika MongoDB tidak menjawab ping dalam satu detik, dan platform berhenti mengirim trafik ke instance tersebut hingga pemeriksaan kembali lolos.

#### Susun aplikasi

Root module membuka koneksi dengan URI dari konfigurasi, serta mendaftarkan validation pipe dan filter untuk setiap route:

```typescript
@@filename(src/app.module)
import { Module, StandardSchemaValidationPipe } from '@nestjs/common';
import { APP_FILTER, APP_PIPE } from '@nestjs/core';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { MongooseModule } from '@nestjs/mongoose';
import { createObserveModule } from '@nestjs/observe';
import { DuplicateKeyFilter } from './common/duplicate-key.filter.js';
import { envSchema, type Env } from './config.js';
import { HealthModule } from './health/health.module.js';
import { ProductsModule } from './products/products.module.js';

export const { ObserveModule, ObserveInstrument } = createObserveModule();

@Module({
  imports: [
    // First, so it shuts down last and still sends what the other modules did.
    ObserveModule.forRoot({
      // Empty until `npx @nestjs/observe link` writes the key pair into .env: the SDK then sends nothing.
      appKey: process.env.OBSERVE_APP_KEY ?? '',
      appSecret: process.env.OBSERVE_APP_SECRET ?? '',
      serviceId: 'products-api',
    }),
    ConfigModule.forRoot({ isGlobal: true, validationSchema: envSchema }),
    MongooseModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) => ({
        uri: config.get('MONGODB_URI', { infer: true }),
        // How long a query waits for a reachable server before it fails (the driver's default is 30s).
        serverSelectionTimeoutMS: 5_000,
        // Builds the schemas' indexes at startup. Production builds them in a release step instead.
        autoIndex: config.get('NODE_ENV', { infer: true }) !== 'production',
        // Every model waits for its collection and indexes before it's injected.
        waitForModelInit: true,
      }),
    }),
    ProductsModule,
    HealthModule,
  ],
  providers: [
    { provide: APP_PIPE, useClass: StandardSchemaValidationPipe },
    { provide: APP_FILTER, useClass: DuplicateKeyFilter },
  ],
})
export class AppModule {}
```

- **`forRootAsync()`** membaca URI dari `ConfigService`, setelah `ConfigModule` memvalidasinya, dan menutup koneksi ketika aplikasi berhenti (lihat [Konfigurasi async](/data/mongodb#async-configuration)).
- **`serverSelectionTimeoutMS`** adalah berapa lama suatu operasi menunggu server MongoDB yang dapat dijangkau. Dengan nilai default driver sebesar 30 detik, sebuah request saat gangguan akan menggantung selama itu sebelum mendapat 500; dengan lima detik, ia mendapat 500 setelah lima detik.
- **`autoIndex`** aktif kecuali di produksi, di mana [langkah rilis](/tutorials/mongodb-crud-api#buat-indeks-di-produksi) yang membangun indeks.
- **`waitForModelInit`** membuat setiap model menunggu `model.init()`, yang membuat collection dan membangun indeks, sebelum di-inject. Tanpanya, Mongoose membangunnya di latar belakang: aplikasi dapat melayani request sebelum indeks unik pada `sku` ada, dan jika collection sudah berisi SKU duplikat, proses build gagal tanpa satu pun baris log lalu aplikasi menerima duplikat sejak saat itu. Dengannya, build yang gagal menghentikan startup dengan error MongoDB. Fitur ini memerlukan `@nestjs/mongoose` 12.0.2 atau lebih baru (lihat [Menunggu indeks](/data/mongodb#wait-for-indexes)).
- **Pipe dan filter adalah provider** dari `AppModule` alih-alih pemanggilan di `main.ts`, sehingga pengujian yang mem-boot `AppModule` tanpa `main.ts` juga mendapatkannya.
- **`ObserveModule` ditempatkan pertama** di `imports`, seperti pada [panduan mulai cepat SDK](/observability/sdk#mulai-cepat): module dimatikan dalam urutan terbalik, sehingga ia berhenti paling akhir dan mengirimkan apa yang dicatat oleh module lainnya (lihat [Shutdown](/observability/sdk#shutdown)). `createObserveModule()` mengembalikannya bersama `ObserveInstrument`, yang diteruskan `main.ts` ke Nest.
- **Pasangan kunci kosong hingga Anda menautkan proyek.** Tanpanya, SDK tidak mengirim apa pun dan menyampaikannya saat startup. `npx @nestjs/observe link` menulis `OBSERVE_APP_KEY` dan `OBSERVE_APP_SECRET` ke dalam `.env`, serta menambahkan `--env-file .env` ke script `start`, sehingga keduanya sudah ada di environment sebelum `AppModule` diimpor, yaitu saat SDK membacanya (lihat [Menautkan dari terminal](/observability/sdk#menautkan-dari-terminal)).

`main.ts` membuat aplikasi di atas adapter Node, dan menambahkan hal-hal yang berada di tepi setiap API. Dengan adapter, opsi aplikasi, termasuk `instrument` di dalamnya, adalah argumen ketiga:

```typescript
@@filename(src/main)
import { ConsoleLogger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { NodeAdapter, type NestNodeApplication } from '@nestjs/platform-node';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { AppModule, ObserveInstrument } from './app.module.js';
import type { Env } from './config.js';

const production = process.env.NODE_ENV === 'production';
const app = await NestFactory.create<NestNodeApplication>(AppModule, new NodeAdapter(), {
  instrument: ObserveInstrument,
  // One JSON object per line in production; readable text in development.
  logger: new ConsoleLogger({ json: production }),
});
app.useSecurityHeaders();
app.enableShutdownHooks();

const config = app.get<ConfigService<Env, true>>(ConfigService);
app.enableCors({ origin: config.get('CORS_ORIGINS', { infer: true }) });

const document = new DocumentBuilder().setTitle('Products API').setVersion('1.0').build();
SwaggerModule.setup('docs', app, () => SwaggerModule.createDocument(app, document));

await app.listen(config.get('PORT', { infer: true }));
```

- **Log JSON di produksi.** `ConsoleLogger` menulis satu objek JSON per baris saat `NODE_ENV` bernilai `production`, dan teks yang mudah dibaca pada kondisi lainnya (lihat [Logging JSON](/application/logger#json-logging)). Ini dibuat sebelum `ConfigModule` membaca `.env`, sehingga ia membaca `NODE_ENV` dari environment proses tempat platform Anda mengaturnya.
- **Header keamanan.** `app.useSecurityHeaders()` mengirimkan header yang sama seperti [Helmet](https://helmetjs.github.io/) dengan nilai default-nya pada setiap response, termasuk error (lihat [Header keamanan](/security/helmet)).
- **Shutdown hook.** `enableShutdownHooks()` membuat aplikasi menutup diri saat menerima `SIGTERM`, yang dikirim oleh platform container pada setiap deploy: server berhenti menerima koneksi, dan `@nestjs/mongoose` menutup koneksi MongoDB.
- **CORS dari konfigurasi.** Tidak ada origin browser yang diizinkan kecuali dicantumkan dalam `CORS_ORIGINS`. Jika dipanggil tanpa `origin`, `enableCors()` akan menjawab setiap situs web dengan `Access-Control-Allow-Origin: *` (lihat [Origin yang diizinkan secara default](/security/cors#origin-yang-diizinkan-secara-default)).
- **Dokumen OpenAPI.** [`@nestjs/swagger`](/openapi/introduction) membangunnya dari controller, dan mengambil request body, parameter query, serta parameter route dari schema Zod yang sama yang memvalidasinya (lihat [Standard Schema](/openapi/introduction#standard-schema-zod-valibot)). Swagger UI berada di `http://localhost:3000/docs`, dan dokumennya di `http://localhost:3000/docs-json`.

Parameter id dalam dokumen OpenAPI, dari `objectId`:

```json
{
  "name": "id",
  "required": true,
  "in": "path",
  "schema": {
    "type": "string",
    "pattern": "^[0-9a-f]{24}$"
  }
}
```

#### Cobalah

Jalankan aplikasi:

```bash
$ npm run start
```

Buat sebuah produk. Response-nya memiliki `id` dan `version`, serta tanpa `_id` atau `__v`:

```bash
$ curl localhost:3000/products --json '{"sku":"kb-001","name":"Mechanical keyboard","description":"Hot-swappable switches","category":"Keyboards","price":12900,"stock":5}'
{"sku":"KB-001","name":"Mechanical keyboard","description":"Hot-swappable switches","category":"keyboards","price":12900,"stock":5,"version":1,"createdAt":"2026-11-23T18:54:18.607Z","updatedAt":"2026-11-23T18:54:18.607Z","id":"6b048bda3718dc2b670713ac"}
```

SKU yang sama dalam huruf kecil dianggap sebagai SKU yang sama, dan indeks unik menolaknya. Nilai berupa objek, seperti yang dikirim oleh injeksi operator, tidak pernah sampai ke MongoDB:

```bash
$ curl localhost:3000/products --json '{"sku":"KB-001","name":"Compact keyboard","category":"keyboards","price":8900,"stock":3}'
{"message":"This sku is already taken","error":"Conflict","statusCode":409,"errorCode":"DUPLICATE_KEY"}
$ curl localhost:3000/products --json '{"sku":"KB-002","name":{"$gt":""},"category":"keyboards","price":8900,"stock":3}'
{"message":["name: Invalid input: expected string, received object"],"error":"Bad Request","statusCode":400}
```

Id dengan format tidak valid adalah kesalahan klien, sedangkan id berformat valid yang tidak cocok dengan apa pun berarti produk tidak ditemukan:

```bash
$ curl localhost:3000/products/not-an-id
{"message":["Invalid ObjectId"],"error":"Bad Request","statusCode":400}
$ curl localhost:3000/products/507f1f77bcf86cd799439011
{"message":"Product not found","error":"Not Found","statusCode":404}
```

Ubah harga dari versi 1. Perubahan kedua dari versi 1 yang sama, oleh klien yang belum melihat perubahan pertama, ditolak; begitu pula versi yang berupa operator:

```bash
$ curl -X PATCH localhost:3000/products/6b048bda3718dc2b670713ac --json '{"price":13900,"version":1}'
{"sku":"KB-001","name":"Mechanical keyboard","description":"Hot-swappable switches","category":"keyboards","price":13900,"stock":5,"version":2,"createdAt":"2026-11-23T18:54:18.607Z","updatedAt":"2026-11-23T18:54:29.338Z","id":"6b048bda3718dc2b670713ac"}
$ curl -X PATCH localhost:3000/products/6b048bda3718dc2b670713ac --json '{"stock":4,"version":1}'
{"message":"Product has changed since version 1","error":"Conflict","statusCode":409,"errorCode":"VERSION_CONFLICT"}
$ curl -X PATCH localhost:3000/products/6b048bda3718dc2b670713ac --json '{"stock":4,"version":{"$gte":0}}'
{"message":["version: Invalid input: expected number, received object"],"error":"Bad Request","statusCode":400}
```

Tambahkan empat mouse dengan cara yang sama, dua di antaranya dengan harga yang sama, lalu telusuri per halaman berdasarkan harga, dua per halaman. Halaman kedua dimulai setelah cursor, yang menyimpan harga dan `_id` produk terakhir. Filter dapat digabungkan, dan pengurutan atau parameter yang tidak dideklarasikan schema akan menghasilkan 400 (`-g` mencegah curl membaca tanda kurung siku sebagai pola):

```bash
$ curl 'localhost:3000/products?category=mice&sort=price&limit=2'
{"items":[{"sku":"MS-001","name":"Wired mouse",...,"price":1900,"stock":12,...,"id":"6b048bef3718dc2b670713ae"},{"sku":"MS-002","name":"Wireless mouse",...,"price":2900,"stock":0,...,"id":"6b048bef3718dc2b670713af"}],"nextCursor":"WzI5MDAsIjZiMDQ4YmVmMzcxOGRjMmI2NzA3MTNhZiJd"}
$ curl 'localhost:3000/products?category=mice&sort=price&limit=2&cursor=WzI5MDAsIjZiMDQ4YmVmMzcxOGRjMmI2NzA3MTNhZiJd'
{"items":[{"sku":"MS-003","name":"Vertical mouse",...,"price":2900,"stock":4,...,"id":"6b048bef3718dc2b670713b0"},{"sku":"MS-004","name":"Trackball",...,"price":4900,"stock":2,...,"id":"6b048bfc3718dc2b670713b1"}],"nextCursor":null}
$ curl 'localhost:3000/products?category=mice&inStock=true&maxPrice=3000'
{"items":[{"sku":"MS-003","name":"Vertical mouse",...,"price":2900,"stock":4,...},{"sku":"MS-001","name":"Wired mouse",...,"price":1900,"stock":12,...}],"nextCursor":null}
$ curl 'localhost:3000/products?sort=stock'
{"message":["sort: Invalid option: expected one of \"-createdAt\"|\"price\"|\"-price\""],"error":"Bad Request","statusCode":400}
$ curl -g 'localhost:3000/products?category[$ne]=mice'
{"message":["Unrecognized key: \"category[$ne]\""],"error":"Bad Request","statusCode":400}
```

Hapus produk tersebut. Penghapusan kedua tidak menemukan apa pun:

```bash
$ curl -i -X DELETE localhost:3000/products/6b048bda3718dc2b670713ac
HTTP/1.1 204 No Content
...
$ curl -X DELETE localhost:3000/products/6b048bda3718dc2b670713ac
{"message":"Product not found","error":"Not Found","statusCode":404}
```

Ketika MongoDB berhenti menjawab, pemeriksaan readiness gagal dalam batas waktu satu detiknya, sementara pemeriksaan liveness tetap lolos:

```bash
$ curl localhost:3000/health/ready
{"status":"ok","info":{"mongodb":{"responseTime":5,"status":"up"}},"error":{},"details":{"mongodb":{"responseTime":5,"status":"up"}}}
$ docker pause catalog-db
$ curl -i localhost:3000/health/ready
HTTP/1.1 503 Service Unavailable
...
{"status":"error","info":{},"error":{"mongodb":{"message":"timeout of 1000ms exceeded","responseTime":1001,"status":"down"}},"details":{"mongodb":{"message":"timeout of 1000ms exceeded","responseTime":1001,"status":"down"}}}
$ curl localhost:3000/health/live
{"status":"ok","info":{},"error":{},"details":{}}
$ docker unpause catalog-db
```

#### Uji aplikasi

Jaminan yang penting di sini berkaitan dengan konkurensi, sehingga pengujian dijalankan terhadap server MongoDB nyata dan mengirim request secara bersamaan dengan `app.inject()` yang disediakan adapter Node, jadi tidak ada server yang perlu melakukan listen. Pengujian mem-boot `AppModule` asli dengan satu perubahan: koneksi diganti dengan koneksi ke database milik berkas pengujian itu sendiri, yang dikosongkan terlebih dahulu oleh `createTestApp()`:

```typescript
@@filename(test/test-app)
import { getConnectionToken } from '@nestjs/mongoose';
import { NodeAdapter, type NestNodeApplication } from '@nestjs/platform-node';
import { Test } from '@nestjs/testing';
import { createConnection } from 'mongoose';
import { AppModule } from '../src/app.module.js';

/**
 * The real AppModule, on a database of its own: `<database in TEST_MONGODB_URI>_<name>`,
 * emptied first. Each test file passes its own name, so files run in parallel.
 */
export async function createTestApp(name: string): Promise<NestNodeApplication> {
  const server = await createConnection(process.env.TEST_MONGODB_URI!).asPromise();
  const connection = server.useDb(`${server.name}_${name}`);
  await connection.dropDatabase();

  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(getConnectionToken())
    .useValue(connection)
    .compile();
  const app = moduleRef.createNestApplication<NestNodeApplication>(new NodeAdapter());
  // Closing the application closes the connection too.
  return app.init();
}
```

`useDb()` berbagi pool koneksi pertama, dan menutup aplikasi akan menutup keduanya. Karena setiap berkas memiliki database sendiri, Vitest dapat menjalankan berkas-berkas tersebut secara paralel. Konfigurasi pengujian memberikan environment yang divalidasi aplikasi saat startup; URI-nya tidak pernah digunakan:

```typescript
@@filename(vitest.config.e2e)
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    globals: true,
    root: './',
    include: ['test/**/*.e2e-spec.ts'],
    env: {
      // Validated at startup; the tests replace the connection with their own.
      MONGODB_URI: 'mongodb://unused-in-tests',
    },
  },
});
```

Berkas pertama mencakup route CRUD dan hal-hal yang ditolaknya:

```typescript
@@filename(test/products.e2e-spec)
import type { NestNodeApplication } from '@nestjs/platform-node';
import { createTestApp } from './test-app.js';

const url = process.env.TEST_MONGODB_URI;

describe.skipIf(!url)('Products API (e2e)', () => {
  let app: NestNodeApplication;

  beforeAll(async () => {
    app = await createTestApp('products');
  });
  afterAll(() => app.close());

  const keyboard = {
    sku: 'kb-001',
    name: 'Mechanical keyboard',
    description: 'Hot-swappable switches',
    category: 'Keyboards',
    price: 12900,
    stock: 5,
  };

  async function create(payload: object) {
    const res = await app.inject({ method: 'POST', url: '/products', payload });
    expect(res.statusCode).toBe(201);
    return res.json<{ id: string; version: number }>();
  }

  it('creates, reads, updates and deletes a product, with `id` and no `_id` or `__v`', async () => {
    const created = await create(keyboard);
    expect(created).toMatchObject({ sku: 'KB-001', category: 'keyboards', version: 1 });
    expect(created).not.toHaveProperty('_id');
    expect(created).not.toHaveProperty('__v');

    const found = await app.inject({ method: 'GET', url: `/products/${created.id}` });
    expect(found.json()).toEqual(created);

    const updated = await app.inject({
      method: 'PATCH',
      url: `/products/${created.id}`,
      payload: { price: 13900, version: 1 },
    });
    expect(updated.statusCode).toBe(200);
    // Only the price changed: the fields the client didn't send are untouched.
    expect(updated.json()).toMatchObject({ ...created, price: 13900, version: 2, updatedAt: expect.any(String) });

    expect((await app.inject({ method: 'DELETE', url: `/products/${created.id}` })).statusCode).toBe(204);
    expect((await app.inject({ method: 'GET', url: `/products/${created.id}` })).statusCode).toBe(404);
  });

  it('answers 400 for a malformed id and 404 for an unknown one', async () => {
    for (const method of ['GET', 'PATCH', 'DELETE'] as const) {
      const res = await app.inject({ method, url: '/products/not-an-id', payload: { stock: 1, version: 1 } });
      expect(res.statusCode).toBe(400);
    }
    const unknown = await app.inject({ method: 'GET', url: '/products/507f1f77bcf86cd799439011' });
    expect(unknown.statusCode).toBe(404);
    const unknownUpdate = await app.inject({
      method: 'PATCH',
      url: '/products/507f1f77bcf86cd799439011',
      payload: { stock: 1, version: 1 },
    });
    expect(unknownUpdate.statusCode).toBe(404);
  });

  it('answers 409 for a duplicate SKU, in any letter case, on create and on update', async () => {
    await create({ ...keyboard, sku: 'MS-001', name: 'Mouse' });
    const duplicate = await app.inject({ method: 'POST', url: '/products', payload: { ...keyboard, sku: 'ms-001' } });
    expect(duplicate.statusCode).toBe(409);
    expect(duplicate.json()).toMatchObject({ errorCode: 'DUPLICATE_KEY' });

    const other = await create({ ...keyboard, sku: 'MS-002', name: 'Mouse 2' });
    const renamed = await app.inject({
      method: 'PATCH',
      url: `/products/${other.id}`,
      payload: { sku: 'MS-001', version: other.version },
    });
    expect(renamed.statusCode).toBe(409);
  });

  it('refuses query operators wherever a value is expected', async () => {
    const { id } = await create({ ...keyboard, sku: 'OP-001' });
    const attempts = [
      { method: 'POST', url: '/products', payload: { ...keyboard, sku: 'OP-002', name: { $gt: '' } } },
      // A version of { $gte: 0 } would match any version, and skip the stale-write check.
      { method: 'PATCH', url: `/products/${id}`, payload: { stock: 0, version: { $gte: 0 } } },
      { method: 'GET', url: '/products?category[$ne]=keyboards' },
      { method: 'GET', url: '/products?category=a&category=b' },
      { method: 'GET', url: `/products?cursor=${encode([{ $gt: 0 }, id])}` },
      { method: 'GET', url: `/products?cursor=${encode([1e300, id])}` },
      { method: 'GET', url: '/products?sort=stock' },
    ] as const;
    for (const attempt of attempts) {
      expect((await app.inject(attempt)).statusCode).toBe(400);
    }
    const product = await app.inject({ method: 'GET', url: `/products/${id}` });
    expect(product.json()).toMatchObject({ name: 'Mechanical keyboard', stock: 5, version: 1 });
  });

  it('refuses an update with nothing to update, or with a null field', async () => {
    const { id } = await create({ ...keyboard, sku: 'NU-001' });
    for (const payload of [{ version: 1 }, { name: null, version: 1 }, { price: 19.99, version: 1 }]) {
      expect((await app.inject({ method: 'PATCH', url: `/products/${id}`, payload })).statusCode).toBe(400);
    }
  });

  it('pages through a filtered list in every sort, without repeating or skipping a product', async () => {
    // Twelve mice at four prices: ties that only the _id tiebreaker orders.
    const ids = new Set<string>();
    for (let i = 0; i < 12; i++) {
      const { id } = await create({ sku: `PG-${i}`, name: `Mouse ${i}`, category: 'mice', price: 1000 + (i % 4) * 500, stock: i % 3 });
      ids.add(id);
    }

    type Item = { id: string; price: number; createdAt: string };
    for (const [sort, key, sign] of [['-createdAt', 'createdAt', -1], ['price', 'price', 1], ['-price', 'price', -1]] as const) {
      const seen: Item[] = [];
      let cursor: string | null = null;
      do {
        const res = await app.inject({
          method: 'GET',
          url: `/products?category=mice&sort=${sort}&limit=5${cursor ? `&cursor=${cursor}` : ''}`,
        });
        expect(res.statusCode).toBe(200);
        const page: { items: Item[]; nextCursor: string | null } = res.json();
        seen.push(...page.items);
        cursor = page.nextCursor;
      } while (cursor);

      expect(seen.map((p) => p.id).sort()).toEqual([...ids].sort());
      expect(seen.every((p) => !('_id' in p))).toBe(true);
      const values = seen.map((p) => (key === 'price' ? p.price : Date.parse(p.createdAt)));
      expect(values).toEqual([...values].sort((a, b) => sign * (a - b)));
    }

    const inStock = await app.inject({ method: 'GET', url: '/products?category=mice&inStock=true&maxPrice=1500' });
    const items = inStock.json<{ items: { price: number; stock: number }[] }>().items;
    expect(items.length).toBeGreaterThan(0);
    expect(items.every((p) => p.stock > 0 && p.price <= 1500)).toBe(true);
  });
});

function encode(value: unknown) {
  return Buffer.from(JSON.stringify(value)).toString('base64url');
}
```

Berkas kedua mengirim penulisan bersamaan. Sepuluh pembaruan yang dilakukan dari versi yang sama harus menghasilkan tepat satu perubahan, dan sepuluh pembuatan dengan SKU yang sama menghasilkan tepat satu produk:

```typescript
@@filename(test/concurrency.e2e-spec)
import type { NestNodeApplication } from '@nestjs/platform-node';
import { createTestApp } from './test-app.js';

const url = process.env.TEST_MONGODB_URI;

describe.skipIf(!url)('Concurrent writes (e2e)', () => {
  let app: NestNodeApplication;

  beforeAll(async () => {
    app = await createTestApp('concurrency');
  });
  afterAll(() => app.close());

  it('applies one of ten concurrent updates of the same version, and refuses the rest', async () => {
    const created = await app.inject({
      method: 'POST',
      url: '/products',
      payload: { sku: 'RACE-1', name: 'Desk mat', category: 'desk', price: 2500, stock: 10 },
    });
    const { id } = created.json<{ id: string }>();

    // Ten clients read version 1, and each sets a stock of its own.
    const results = await Promise.all(
      Array.from({ length: 10 }, (_, i) =>
        app.inject({ method: 'PATCH', url: `/products/${id}`, payload: { stock: i, version: 1 } }),
      ),
    );

    const statuses = results.map((res) => res.statusCode);
    expect(statuses.sort()).toEqual([200, ...Array(9).fill(409)]);
    const winner = results.find((res) => res.statusCode === 200)!.json<{ stock: number }>();
    const product = (await app.inject({ method: 'GET', url: `/products/${id}` })).json();
    expect(product).toMatchObject({ version: 2, stock: winner.stock });
  });

  it('creates one of ten concurrent products with the same SKU', async () => {
    const results = await Promise.all(
      Array.from({ length: 10 }, (_, i) =>
        app.inject({
          method: 'POST',
          url: '/products',
          payload: { sku: 'race-2', name: `Lamp ${i}`, category: 'desk', price: 4900, stock: 1 },
        }),
      ),
    );
    expect(results.map((res) => res.statusCode).sort()).toEqual([201, ...Array(9).fill(409)]);
  });
});
```

Tambahkan script ke `package.json`:

```json
"test:e2e": "vitest run --config ./vitest.config.e2e.ts"
```

Jalankan kedua berkas terhadap container MongoDB. Nama database mereka mengikuti nama pada URI, di sini `catalog_test_products` dan `catalog_test_concurrency`:

```bash
$ TEST_MONGODB_URI=mongodb://localhost:27017/catalog_test npm run test:e2e

 Test Files  2 passed (2)
      Tests  8 passed (8)
```

Hapus `version` dari filter `findOneAndUpdate()` di dalam `update()`, maka pengujian konkurensi pertama akan gagal: kesepuluh pembaruan berhasil dan saling menimpa satu sama lain. Hapus `_id` dari kondisi cursor di dalam `list()`, maka pengujian paginasi akan gagal: produk yang memiliki harga sama di batas halaman akan terlewati. Hapus `waitForModelInit` dari `AppModule`, maka `onModuleInit()` dapat memeriksa indeks saat Mongoose masih membangunnya: aplikasi menolak untuk berjalan, dan kedua berkas gagal sebelum pengujian pertamanya.

#### Buat indeks di produksi

Membangun indeks akan membaca seluruh collection dan memperlambat setiap request lain selama proses berlangsung. Dokumentasi Mongoose merekomendasikan untuk mematikan `autoIndex` di produksi karena alasan tersebut, seperti yang dilakukan `AppModule` saat `NODE_ENV` bernilai `production`. Sebagai gantinya, langkah rilis akan membangun indeks sekali per rilis, sebelum versi baru dijalankan:

```typescript
@@filename(src/create-indexes)
import { createConnection } from 'mongoose';
import { envSchema } from './config.js';
import { Product, ProductSchema } from './products/product.schema.js';

// A release step: builds the indexes the schemas declare, before the new version starts.
const { MONGODB_URI } = envSchema.parse(process.env);
const connection = await createConnection(MONGODB_URI, { autoIndex: false }).asPromise();
try {
  // Creates the missing indexes and changes nothing else: unlike syncIndexes(), it never drops one.
  await connection.model(Product.name, ProductSchema).createIndexes();
  console.log('Indexes of products:', (await connection.collection('products').indexes()).map((index) => index.name));
} finally {
  await connection.close();
}
```

Ini adalah script Mongoose biasa, karena `AppModule` akan menolak berjalan tanpa indeks yang dibuat oleh script ini. `createIndexes()` menambahkan indeks yang belum ada; `syncIndexes()` juga akan menghapus indeks yang tidak dideklarasikan oleh schema, termasuk indeks yang sengaja ditambahkan secara manual.

Tambahkan script ke `package.json`. `--env-file-if-exists` (Node.js 22.9 atau lebih baru) membaca `.env` saat pengembangan, dan tidak mengubah apa pun di tempat platform mengatur environment:

```json
"db:indexes": "node --env-file-if-exists=.env dist/create-indexes.js"
```

Menjalankan aplikasi di produksi sebelum langkah rilis akan ditolak, daripada menerima SKU duplikat tanpa indeks unik (stack trace dipersingkat):

```bash
$ npm run build
$ NODE_ENV=production npm run start:prod
...
Error: Missing indexes on products: [{"sku":1},{"createdAt":-1,"_id":-1},{"price":1,"_id":1},{"category":1,"createdAt":-1,"_id":-1},{"category":1,"price":1,"_id":1}]. Run npm run db:indexes.
```

Setelah langkah rilis, aplikasi berjalan dan mencatat log dalam format JSON:

```bash
$ npm run db:indexes
Indexes of products: [
  '_id_',
  'sku_1',
  'createdAt_-1__id_-1',
  'price_1__id_1',
  'category_1_createdAt_-1__id_-1',
  'category_1_price_1__id_1'
]
$ NODE_ENV=production npm run start:prod
...
{"level":"log","pid":2641,"timestamp":1795460206229,"message":"Nest application successfully started","context":"NestApplication"}
```

#### Daftar periksa produksi

- **Atur `NODE_ENV` ke `production`**, lalu jalankan `npm run build` dan `npm run db:indexes` sebagai langkah rilis, sebelum versi baru dijalankan. Indeks baru pada collection besar memerlukan waktu untuk dibangun: tambahkan pada rilis tersendiri sebelum rilis yang query-nya membutuhkannya.
- **Jalankan MongoDB sebagai replica set**, seperti yang dilakukan layanan MongoDB terkelola. Satu server tunggal merupakan titik kegagalan tunggal, dan transaksi multi-dokumen—yang tidak dibutuhkan oleh API ini—memerlukan replica set. URI `mongodb+srv://` dari layanan terkelola lolos pemeriksaan konfigurasi.
- **Buat pengguna database aplikasi dengan peran `readWrite` hanya pada databasenya saja**, lalu simpan kredensialnya di secret store platform Anda yang di-inject sebagai `MONGODB_URI` saat runtime, bukan di dalam image atau berkas `.env` yang di-commit.
- **Atur `CORS_ORIGINS` ke origin aplikasi web Anda**, beserta skemanya tanpa path, atau biarkan kosong jika tidak ada browser yang memanggil API.
- **Arahkan probe platform ke health check**: liveness ke `/health/live`, readiness ke `/health/ready`. Jika MongoDB tidak dapat dijangkau saat startup, `@nestjs/mongoose` mencoba sembilan kali dengan jeda tiga detik, setiap percobaan menunggu `serverSelectionTimeoutMS`, dan proses keluar dengan error sekitar 70 detik setelah dijalankan.
- **Kumpulkan log JSON dari stdout** menggunakan log driver platform Anda.
- **Pastikan setiap nilai yang masuk ke filter melewati schema**, di setiap route, cursor, dan header baru: itulah yang mencegah injeksi operator.
- **Berikan pasangan kunci Observe tersendiri untuk produksi**, dari halaman **API Keys** proyek, sebagai `OBSERVE_APP_KEY` dan `OBSERVE_APP_SECRET` di environment platform: `start:prod` tidak memuat `.env`. [NestJS Observe](/observability/overview) kemudian mencatat setiap request beserta latensi dan tingkat kegagalannya per route, serta trace untuk masing-masing, dengan query MongoDB yang dijalankan di bawah method yang menjalankannya dan nilai-nilainya telah dihapus (lihat [Query database dan HTTP keluar](/observability/sdk#query-basis-data-dan-http-keluar)). Query daftar yang kehilangan indeksnya akan terlihat sebagai route yang lambat sebelum pengguna mengeluh.

#### Langkah selanjutnya

- Izinkan pengguna mendaftar dan masuk dengan access dan refresh token JWT, serta berikan pemilik pada setiap produk: [Membangun REST API dengan autentikasi JWT](/tutorials/rest-api-jwt-authentication) menambahkan fitur masuk ke API seperti ini, langkah demi langkah.
- Tentukan siapa yang boleh mengedit katalog: [Otorisasi](/security/authorization), seperti yang dilakukan [tutorial e-commerce](/tutorials/ecommerce-backend#biarkan-staf-mengelola-katalog) untuk staf.
- Batasi seberapa cepat klien dapat memanggil API: [Rate limiting](/security/rate-limiting).
- Bentuk response dengan schema alih-alih `toJSON`: [Serialisasi berbasis schema](/application/serialization#serialisasi-berbasis-schema).
- Lebih banyak tentang Mongoose di Nest, mulai dari subdokumen hingga banyak database: [MongoDB](/data/mongodb).
