### Mongo

Nest mendukung dua metode untuk berintegrasi dengan basis data [MongoDB](https://www.mongodb.com/). Anda dapat menggunakan module [TypeORM](https://github.com/typeorm/typeorm) yang dijelaskan di [bab TypeORM](/data/typeorm), yang memiliki konektor untuk MongoDB, atau menggunakan [Mongoose](https://mongoosejs.com), alat pemodelan objek MongoDB paling populer. Bab ini menjelaskan metode yang kedua, menggunakan package khusus `@nestjs/mongoose`.

> info **Petunjuk** Untuk REST API CRUD lengkap pada MongoDB, dengan id yang tervalidasi, error duplicate-key, paginasi cursor, dan pembaruan yang tidak pernah hilang, ikuti [Membangun REST API CRUD dengan Node.js dan MongoDB](/tutorials/mongodb-crud-api).

Mulai dengan menginstal dependensi yang diperlukan:

```bash
$ npm i @nestjs/mongoose mongoose
```

Setelah proses instalasi selesai, impor `MongooseModule` ke dalam root `AppModule`:

```typescript
@@filename(app.module)
import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';

@Module({
  imports: [MongooseModule.forRoot('mongodb://localhost/nest')],
})
export class AppModule {}
```

Method `forRoot()` menerima objek konfigurasi yang sama seperti `mongoose.connect()` dari package Mongoose, sebagaimana dijelaskan dalam [panduan koneksi Mongoose](https://mongoosejs.com/docs/connections.html).

#### Injeksi model

Dengan Mongoose, semuanya diturunkan dari [Schema](https://mongoosejs.com/docs/guide.html). Setiap schema dipetakan ke sebuah collection MongoDB dan mendefinisikan bentuk dokumen di dalam collection tersebut. Schema digunakan untuk mendefinisikan [Model](https://mongoosejs.com/docs/models.html). Model bertanggung jawab untuk membuat dan membaca dokumen dari basis data MongoDB yang mendasarinya.

Anda dapat membuat schema menggunakan decorator NestJS, atau secara manual dengan Mongoose itu sendiri. Menggunakan decorator untuk membuat schema sangat mengurangi boilerplate dan meningkatkan keterbacaan kode secara keseluruhan.

Mari kita definisikan `CatSchema`:

```typescript
@@filename(schemas/cat.schema)
import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';

export type CatDocument = HydratedDocument<Cat>;

@Schema()
export class Cat {
  @Prop()
  name: string;

  @Prop()
  age: number;

  @Prop()
  breed: string;
}

export const CatSchema = SchemaFactory.createForClass(Cat);
```

> info **Petunjuk** Anda juga dapat menghasilkan definisi schema mentah menggunakan class `DefinitionsFactory` (dari package `@nestjs/mongoose`). Ini memungkinkan Anda memodifikasi secara manual definisi schema yang dihasilkan dari metadata yang Anda berikan, yang berguna untuk kasus-kasus khusus di mana semuanya mungkin sulit direpresentasikan dengan decorator.

Decorator `@Schema()` menandai sebuah class sebagai definisi schema. Decorator ini memetakan class `Cat` ke sebuah collection MongoDB dengan nama yang sama, tetapi dengan tambahan "s" di akhir, sehingga nama collection akhirnya adalah `cats`. Decorator ini menerima satu argumen opsional, yaitu objek opsi schema. Anggap saja sebagai objek yang biasanya Anda teruskan sebagai argumen kedua dari constructor class `mongoose.Schema` (mis., `new mongoose.Schema(_, options)`). Untuk mempelajari lebih lanjut opsi schema yang tersedia, lihat dokumentasi [opsi schema Mongoose](https://mongoosejs.com/docs/guide.html#options).

Decorator `@Prop()` mendefinisikan sebuah property dalam dokumen. Misalnya, definisi schema di atas mendefinisikan tiga property: `name`, `age`, dan `breed`. [Tipe schema](https://mongoosejs.com/docs/schematypes.html) untuk property ini disimpulkan secara otomatis berkat kemampuan metadata (dan refleksi) TypeScript. Namun, dalam skenario yang lebih kompleks di mana tipe tidak dapat direfleksikan secara implisit (misalnya, array atau struktur objek bersarang), Anda harus menunjukkan tipe secara eksplisit, sebagai berikut:

```typescript
@Prop([String])
tags: string[];
```

Sebagai alternatif, decorator `@Prop()` menerima argumen objek opsi (baca lebih lanjut tentang [opsi tipe schema yang tersedia](https://mongoosejs.com/docs/schematypes.html#schematype-options)). Dengannya, Anda dapat menunjukkan apakah suatu property wajib diisi, menentukan nilai default, atau menandainya sebagai immutable. Misalnya:

```typescript
@Prop({ required: true })
name: string;
```

Untuk menentukan relasi ke model lain (untuk di-populate nanti), gunakan juga decorator `@Prop()`. Misalnya, jika `Cat` memiliki `Owner` yang disimpan di collection berbeda bernama `owners`, property tersebut harus memiliki opsi `type` dan `ref`:

```typescript
import mongoose from 'mongoose';
import { Owner } from '../owners/schemas/owner.schema.js';

// inside the class definition
@Prop({ type: mongoose.Schema.Types.ObjectId, ref: 'Owner' })
owner: Owner;
```

Jika terdapat beberapa owner, konfigurasi property Anda seharusnya terlihat sebagai berikut:

```typescript
@Prop({ type: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Owner' }] })
owners: Owner[];
```

Jika Anda tidak bermaksud untuk selalu melakukan populate pada referensi ke collection lain, pertimbangkan untuk menggunakan `mongoose.Types.ObjectId` sebagai tipenya:

```typescript
@Prop({ type: mongoose.Schema.Types.ObjectId, ref: 'Owner' })
// This ensures the field is not confused with a populated reference
owner: mongoose.Types.ObjectId;
```

Kemudian, saat Anda perlu melakukan populate secara selektif nanti, gunakan fungsi repository yang menentukan tipe yang benar:

```typescript
import { Owner } from './schemas/owner.schema.js';

// e.g. inside a service or repository
async findAllPopulated() {
  return this.catModel.find().populate<{ owner: Owner }>("owner");
}
```

> info **Petunjuk** Jika tidak ada dokumen asing untuk di-populate, tipenya bisa berupa `Owner | null`, bergantung pada [konfigurasi Mongoose](https://mongoosejs.com/docs/populate.html#doc-not-found) Anda. Sebagai alternatif, proses ini mungkin melempar error, yang dalam hal ini tipenya adalah `Owner`.

Terakhir, Anda juga dapat meneruskan definisi schema **raw** ke decorator. Ini berguna ketika, misalnya, suatu property merepresentasikan objek bersarang yang tidak didefinisikan sebagai class. Untuk ini, gunakan fungsi `raw()` dari package `@nestjs/mongoose`, sebagai berikut:

```typescript
@Prop(raw({
  firstName: { type: String },
  lastName: { type: String }
}))
details: Record<string, any>;
```

Sebagai alternatif, jika Anda lebih suka **tidak menggunakan decorator**, Anda dapat mendefinisikan schema secara manual. Misalnya:

```typescript
export const CatSchema = new mongoose.Schema({
  name: String,
  age: Number,
  breed: String,
});
```

Berkas `cat.schema` berada di dalam folder `schemas` pada direktori `cats`, tempat `CatsModule` juga didefinisikan. Meskipun Anda dapat menyimpan berkas schema di mana pun Anda suka, kami menyarankan untuk menyimpannya di dekat objek **domain** terkait, di direktori module yang sesuai.

Mari kita lihat `CatsModule`:

```typescript
@@filename(cats.module)
import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { CatsController } from './cats.controller.js';
import { CatsService } from './cats.service.js';
import { Cat, CatSchema } from './schemas/cat.schema.js';

@Module({
  imports: [MongooseModule.forFeature([{ name: Cat.name, schema: CatSchema }])],
  controllers: [CatsController],
  providers: [CatsService],
})
export class CatsModule {}
```

`MongooseModule` menyediakan method `forFeature()` untuk mengonfigurasi module, termasuk mendefinisikan model mana yang harus didaftarkan dalam scope saat ini. Untuk menggunakan model tersebut di module lain juga, tambahkan `MongooseModule` ke array `exports` pada `CatsModule` dan impor `CatsModule` di module lain tersebut.

Setelah Anda mendaftarkan schema, Anda dapat menyuntikkan model `Cat` ke dalam `CatsService` menggunakan decorator `@InjectModel()`:

```typescript
@@filename(cats.service)
import { Model } from 'mongoose';
import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Cat } from './schemas/cat.schema.js';
import { CreateCatDto } from './dto/create-cat.dto.js';

@Injectable()
export class CatsService {
  constructor(@InjectModel(Cat.name) private catModel: Model<Cat>) {}

  async create(createCatDto: CreateCatDto): Promise<Cat> {
    const createdCat = new this.catModel(createCatDto);
    return createdCat.save();
  }

  async findAll(): Promise<Cat[]> {
    return this.catModel.find().exec();
  }
}
@@switch
import { Model } from 'mongoose';
import { Injectable, Dependencies } from '@nestjs/common';
import { getModelToken } from '@nestjs/mongoose';
import { Cat } from './schemas/cat.schema.js';

@Injectable()
@Dependencies(getModelToken(Cat.name))
export class CatsService {
  constructor(catModel) {
    this.catModel = catModel;
  }

  async create(createCatDto) {
    const createdCat = new this.catModel(createCatDto);
    return createdCat.save();
  }

  async findAll() {
    return this.catModel.find().exec();
  }
}
```

#### Menunggu indeks

Saat Mongoose mengompilasi sebuah model, ia membuat collection model tersebut dan membangun indeks yang dideklarasikan oleh schema-nya di latar belakang. Nest tidak menunggu proses tersebut: aplikasi dapat melayani request sebelum indeks unik ada, dan proses build yang gagal, misalnya karena collection sudah berisi duplikat, tidak terdeteksi. Aplikasi tetap berjalan dan menerima duplikat yang seharusnya ditolak oleh indeks. Untuk membuat setiap provider model menunggu `model.init()` sebelum selesai di-resolve, atur `waitForModelInit` (tersedia di `@nestjs/mongoose` 12.0.2 dan versi yang lebih baru):

```typescript
@Module({
  imports: [MongooseModule.forRoot('mongodb://localhost/nest', { waitForModelInit: true })],
})
export class AppModule {}
```

Dengan `forRootAsync()`, kembalikan opsi tersebut dari factory, di sebelah `uri`. Jika opsi ini aktif, model yang di-inject sudah memiliki collection dan indeksnya, dan `init()` yang gagal akan menggagalkan proses startup aplikasi dengan error MongoDB: kunci duplikat pada indeks unik (`E11000`), opsi indeks yang bertentangan, atau tidak adanya izin untuk membuat indeks. Proses startup juga menunggu pembangunan indeks tersebut selesai, sehingga indeks baru pada collection yang besar akan memperlambatnya.

Opsi ini juga dapat diatur pada satu model tertentu, di dalam entri `forFeature()` atau `forFeatureAsync()`, yang akan menimpa pengaturan koneksi ke arah mana pun. Discriminator dari model tersebut akan mengikutinya:

```typescript
MongooseModule.forFeature([{ name: Cat.name, schema: CatSchema, waitForModelInit: true }]),
```

> info **Petunjuk** Penungguan ini dilewati selama koneksi belum terbuka, seperti saat menggunakan `lazyConnection: true`. Dengan `autoIndex: false`, `model.init()` tidak membangun indeks, sehingga tidak ada yang perlu ditunggu. Di lingkungan produksi, di mana tahap rilis biasanya membangun indeks tersebut, gunakan `Model.diffIndexes()` untuk memastikan tidak ada indeks yang terlewat.

#### Koneksi

Terkadang, Anda mungkin perlu mengakses objek [Mongoose Connection](https://mongoosejs.com/docs/api.html#Connection) asli, misalnya untuk memanggil API aslinya. Inject koneksi Mongoose menggunakan decorator `@InjectConnection()` sebagai berikut:

```typescript
import { Injectable } from '@nestjs/common';
import { InjectConnection } from '@nestjs/mongoose';
import { Connection } from 'mongoose';

@Injectable()
export class CatsService {
  constructor(@InjectConnection() private connection: Connection) {}
}
```

#### Sesi

Untuk memulai sesi dengan Mongoose, inject koneksi database menggunakan `@InjectConnection()` alih-alih memanggil `mongoose.startSession()` secara langsung. Hal ini terintegrasi dengan sistem dependency injection Nest dan memastikan sesi dimulai pada koneksi yang dikelola oleh Nest.

Berikut adalah contoh cara memulai sebuah sesi:

```typescript
import { Injectable } from '@nestjs/common';
import { InjectConnection } from '@nestjs/mongoose';
import { Connection } from 'mongoose';

@Injectable()
export class CatsService {
  constructor(@InjectConnection() private readonly connection: Connection) {}

  async startTransaction() {
    const session = await this.connection.startSession();
    session.startTransaction();
    // Your transaction logic here
  }
}
```

Dalam contoh ini, `@InjectConnection()` meng-inject koneksi Mongoose ke dalam service. Anda kemudian dapat memanggil `connection.startSession()` untuk memulai sesi baru dan menggunakannya untuk mengelola transaksi database, memastikan operasi atomik di beberapa query. Setelah memulai transaksi, ingatlah untuk melakukan commit atau abort berdasarkan logika Anda, dan akhiri sesi saat selesai.

#### Beberapa database

Beberapa proyek memerlukan lebih dari satu koneksi database, dan module ini juga mendukungnya. Untuk bekerja dengan beberapa koneksi, buat koneksinya terlebih dahulu. Dalam kasus ini, penamaan koneksi bersifat **wajib**.

```typescript
@@filename(app.module)
import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';

@Module({
  imports: [
    MongooseModule.forRoot('mongodb://localhost/test', {
      connectionName: 'cats',
    }),
    MongooseModule.forRoot('mongodb://localhost/users', {
      connectionName: 'users',
    }),
  ],
})
export class AppModule {}
```

> warning **Perhatian** Jangan membuat beberapa koneksi tanpa nama atau dengan nama yang sama, karena keduanya akan saling menimpa.

Dengan pengaturan ini, Anda harus memberi tahu method `MongooseModule.forFeature()` koneksi mana yang akan digunakan:

```typescript
@Module({
  imports: [
    MongooseModule.forFeature([{ name: Cat.name, schema: CatSchema }], 'cats'),
  ],
})
export class CatsModule {}
```

Anda juga dapat meng-inject objek `Connection` untuk koneksi tertentu:

```typescript
import { Injectable } from '@nestjs/common';
import { InjectConnection } from '@nestjs/mongoose';
import { Connection } from 'mongoose';

@Injectable()
export class CatsService {
  constructor(@InjectConnection('cats') private connection: Connection) {}
}
```

Untuk meng-inject `Connection` tertentu ke dalam custom provider (misalnya, factory provider), gunakan fungsi `getConnectionToken()` dengan meneruskan nama koneksi sebagai argumen:

```typescript
{
  provide: CatsService,
  useFactory: (catsConnection: Connection) => {
    return new CatsService(catsConnection);
  },
  inject: [getConnectionToken('cats')],
}
```

Untuk meng-inject model dari koneksi bernama, teruskan nama koneksi sebagai argumen kedua pada decorator `@InjectModel()`:

```typescript
@@filename(cats.service)
@Injectable()
export class CatsService {
  constructor(@InjectModel(Cat.name, 'cats') private catModel: Model<Cat>) {}
}
@@switch
@Injectable()
@Dependencies(getModelToken(Cat.name, 'cats'))
export class CatsService {
  constructor(catModel) {
    this.catModel = catModel;
  }
}
```

#### Hook (middleware)

Middleware (juga disebut hook pre dan post) adalah fungsi yang menerima kendali selama eksekusi fungsi async. Middleware ditentukan di tingkat schema dan berguna untuk menulis plugin (lihat [dokumentasi middleware Mongoose](https://mongoosejs.com/docs/middleware.html)). Memanggil `pre()` atau `post()` setelah mengompilasi model tidak akan berfungsi di Mongoose. Untuk mendaftarkan hook **sebelum** pendaftaran model, gunakan method `forFeatureAsync()` dari `MongooseModule` bersama dengan factory provider (yaitu, `useFactory`). Dengan teknik ini, Anda dapat mengakses objek schema, lalu menggunakan method `pre()` atau `post()` untuk mendaftarkan hook pada schema tersebut. Contohnya:

```typescript
@Module({
  imports: [
    MongooseModule.forFeatureAsync([
      {
        name: Cat.name,
        useFactory: () => {
          const schema = CatSchema;
          schema.pre('save', function () {
            console.log('Hello from pre save');
          });
          return schema;
        },
      },
    ]),
  ],
})
export class AppModule {}
```

Seperti [factory provider](/fundamentals/custom-providers#factory-providers-usefactory) lainnya, fungsi factory dapat bersifat `async` dan dapat meng-inject dependensi melalui `inject`.

```typescript
@Module({
  imports: [
    MongooseModule.forFeatureAsync([
      {
        name: Cat.name,
        imports: [ConfigModule],
        useFactory: (configService: ConfigService) => {
          const schema = CatSchema;
          schema.pre('save', function() {
            console.log(
              `${configService.get('APP_NAME')}: Hello from pre save`,
            );
          });
          return schema;
        },
        inject: [ConfigService],
      },
    ]),
  ],
})
export class AppModule {}
```

#### Plugin

Untuk mendaftarkan [plugin](https://mongoosejs.com/docs/plugins.html) bagi schema tertentu, gunakan method `forFeatureAsync()`:

```typescript
import autopopulate from 'mongoose-autopopulate';

@Module({
  imports: [
    MongooseModule.forFeatureAsync([
      {
        name: Cat.name,
        useFactory: () => {
          const schema = CatSchema;
          schema.plugin(autopopulate);
          return schema;
        },
      },
    ]),
  ],
})
export class AppModule {}
```

Untuk mendaftarkan plugin bagi semua schema sekaligus, panggil method `.plugin()` dari objek `Connection`. Anda harus mengakses koneksi sebelum model dibuat; untuk melakukannya, gunakan opsi `connectionFactory`:

```typescript
@@filename(app.module)
import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import autopopulate from 'mongoose-autopopulate';

@Module({
  imports: [
    MongooseModule.forRoot('mongodb://localhost/test', {
      connectionFactory: (connection) => {
        connection.plugin(autopopulate);
        return connection;
      }
    }),
  ],
})
export class AppModule {}
```

#### Discriminator

[Discriminator](https://mongoosejs.com/docs/discriminators.html) adalah mekanisme pewarisan schema. Fitur ini memungkinkan Anda memiliki beberapa model dengan schema yang saling tumpang tindih di atas collection MongoDB yang sama.

Misalkan Anda ingin melacak berbagai jenis event dalam satu collection. Setiap event memiliki timestamp.

```typescript
@@filename(event.schema)
@Schema({ discriminatorKey: 'kind' })
export class Event {
  @Prop({
    type: String,
    required: true,
    enum: [ClickedLinkEvent.name, SignUpEvent.name],
  })
  kind: string;

  @Prop({ type: Date, required: true })
  time: Date;
}

export const EventSchema = SchemaFactory.createForClass(Event);
```

> info **Petunjuk** Mongoose membedakan model discriminator melalui "discriminator key", yang secara default adalah `__t`. Mongoose menambahkan path String bernama `__t` ke schema Anda dan menggunakannya untuk melacak discriminator mana yang menjadi asal instance sebuah dokumen.
> Anda juga dapat menggunakan opsi `discriminatorKey` untuk menentukan path diskriminasi.

Instance `SignUpEvent` dan `ClickedLinkEvent` akan disimpan dalam collection yang sama dengan event generik.

Sekarang, mari kita definisikan class `ClickedLinkEvent`, sebagai berikut:

```typescript
@@filename(click-link-event.schema)
@Schema()
export class ClickedLinkEvent {
  kind: string;
  time: Date;

  @Prop({ type: String, required: true })
  url: string;
}

export const ClickedLinkEventSchema = SchemaFactory.createForClass(ClickedLinkEvent);
```

Dan class `SignUpEvent`:

```typescript
@@filename(sign-up-event.schema)
@Schema()
export class SignUpEvent {
  kind: string;
  time: Date;

  @Prop({ type: String, required: true })
  user: string;
}

export const SignUpEventSchema = SchemaFactory.createForClass(SignUpEvent);
```

Dengan ini, gunakan opsi `discriminators` untuk mendaftarkan discriminator bagi schema tertentu. Opsi ini berfungsi baik dengan `MongooseModule.forFeature()` maupun `MongooseModule.forFeatureAsync()`:

```typescript
@@filename(event.module)
import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';

@Module({
  imports: [
    MongooseModule.forFeature([
      {
        name: Event.name,
        schema: EventSchema,
        discriminators: [
          { name: ClickedLinkEvent.name, schema: ClickedLinkEventSchema },
          { name: SignUpEvent.name, schema: SignUpEventSchema },
        ],
      },
    ]),
  ]
})
export class EventsModule {}
```

#### Pengujian

Saat melakukan unit test pada aplikasi, Anda biasanya ingin menghindari koneksi database apa pun agar test suite lebih sederhana disiapkan dan lebih cepat dijalankan. Namun, class Anda mungkin bergantung pada model yang diambil dari instance koneksi. Untuk me-resolve class tersebut, buatlah model mock.

Untuk mempermudah hal ini, package `@nestjs/mongoose` mengekspos fungsi `getModelToken()` yang mengembalikan [injection token](/fundamentals/custom-providers#di-fundamentals) siap pakai berdasarkan nama model. Dengan menggunakan token ini, Anda dapat menyediakan implementasi mock menggunakan teknik [custom provider](/fundamentals/custom-providers) standar mana pun, termasuk `useClass`, `useValue`, dan `useFactory`. Contohnya:

```typescript
@Module({
  providers: [
    CatsService,
    {
      provide: getModelToken(Cat.name),
      useValue: catModel,
    },
  ],
})
export class CatsModule {}
```

Dalam contoh ini, sebuah `catModel` (instance objek) yang di-hardcode akan disediakan setiap kali konsumen mana pun meng-inject `Model<Cat>` menggunakan decorator `@InjectModel()`.

<app-banner-courses></app-banner-courses>

#### Konfigurasi async

Saat Anda perlu meneruskan opsi module secara async alih-alih secara statis, gunakan method `forRootAsync()`. Seperti kebanyakan dynamic module, Nest menyediakan beberapa teknik untuk konfigurasi async.

Salah satu tekniknya adalah menggunakan fungsi factory:

```typescript
MongooseModule.forRootAsync({
  useFactory: () => ({
    uri: 'mongodb://localhost/nest',
  }),
});
```

Seperti [factory provider](/fundamentals/custom-providers#factory-providers-usefactory) lainnya, fungsi factory dapat bersifat `async` dan dapat meng-inject dependensi melalui `inject`.

```typescript
MongooseModule.forRootAsync({
  imports: [ConfigModule],
  useFactory: async (configService: ConfigService) => ({
    uri: configService.get<string>('MONGODB_URI'),
  }),
  inject: [ConfigService],
});
```

Sebagai alternatif, Anda dapat mengonfigurasi `MongooseModule` menggunakan class alih-alih factory, seperti yang ditunjukkan di bawah ini:

```typescript
MongooseModule.forRootAsync({
  useClass: MongooseConfigService,
});
```

Konstruksi di atas menginstansiasi `MongooseConfigService` di dalam `MongooseModule` dan menggunakannya untuk membuat objek opsi yang diperlukan. Dalam contoh ini, `MongooseConfigService` harus mengimplementasikan interface `MongooseOptionsFactory`, seperti yang ditunjukkan di bawah ini. `MongooseModule` akan memanggil method `createMongooseOptions()` pada objek yang diinstansiasi dari class yang disediakan.

```typescript
@Injectable()
export class MongooseConfigService implements MongooseOptionsFactory {
  createMongooseOptions(): MongooseModuleOptions {
    return {
      uri: 'mongodb://localhost/nest',
    };
  }
}
```

Untuk menggunakan kembali provider opsi yang sudah ada alih-alih membuat salinan privat di dalam `MongooseModule`, gunakan sintaks `useExisting`. Provider tersebut harus mengimplementasikan interface `MongooseOptionsFactory`:

```typescript
MongooseModule.forRootAsync({
  imports: [ConfigModule],
  useExisting: ConfigService,
});
```

#### Event koneksi

Anda dapat mendengarkan [event koneksi](https://mongoosejs.com/docs/connections.html#connection-events) Mongoose menggunakan opsi konfigurasi `onConnectionCreate`. Nest memanggil fungsi ini untuk setiap koneksi segera setelah koneksi dibuat, sebelum koneksi terbuka, sehingga Anda dapat mendaftarkan listener untuk event `connected`, `open`, `disconnected`, `reconnected`, dan `disconnecting`, seperti yang ditunjukkan di bawah ini:

```typescript
MongooseModule.forRoot('mongodb://localhost/test', {
  onConnectionCreate: (connection: Connection) => {
    connection.on('connected', () => console.log('connected'));
    connection.on('open', () => console.log('open'));
    connection.on('disconnected', () => console.log('disconnected'));
    connection.on('reconnected', () => console.log('reconnected'));
    connection.on('disconnecting', () => console.log('disconnecting'));

    return connection;
  },
}),
```

Cuplikan kode ini membuat koneksi ke database MongoDB di `mongodb://localhost/test`. Opsi `onConnectionCreate` menyiapkan event listener untuk memantau status koneksi:

- `connected`: Dipicu saat koneksi berhasil dibuat.
- `open`: Dipicu saat koneksi terbuka sepenuhnya dan siap untuk operasi.
- `disconnected`: Dipanggil saat koneksi terputus.
- `reconnected`: Dipanggil saat koneksi terhubung kembali setelah sempat terputus.
- `disconnecting`: Terjadi saat koneksi sedang dalam proses penutupan.

Anda juga dapat menggunakan property `onConnectionCreate` dalam konfigurasi async yang dibuat dengan `MongooseModule.forRootAsync()`:

```typescript
MongooseModule.forRootAsync({
  useFactory: () => ({
    uri: 'mongodb://localhost/test',
    onConnectionCreate: (connection: Connection) => {
      // Register event listeners here
      return connection;
    },
  }),
}),
```

#### Subdokumen

Untuk menyarangkan subdokumen di dalam dokumen induk, definisikan schema Anda sebagai berikut:

```typescript
@@filename(name.schema)
@Schema()
export class Name {
  @Prop()
  firstName: string;

  @Prop()
  lastName: string;
}

export const NameSchema = SchemaFactory.createForClass(Name);
```

Kemudian referensikan subdokumen tersebut di dalam schema induk:

```typescript
@@filename(person.schema)
@Schema()
export class Person {
  @Prop(NameSchema)
  name: Name;
}

export const PersonSchema = SchemaFactory.createForClass(Person);

export type PersonDocumentOverride = {
  name: Types.Subdocument<Types.ObjectId> & Name;
};

export type PersonDocument = HydratedDocument<Person, PersonDocumentOverride>;
```

Untuk menyertakan beberapa subdokumen, gunakan array dari subdokumen. Pastikan untuk menimpa tipe property-nya sesuai kebutuhan:

```typescript
@@filename(person.schema)
@Schema()
export class Person {
  @Prop([NameSchema])
  name: Name[];
}

export const PersonSchema = SchemaFactory.createForClass(Person);

export type PersonDocumentOverride = {
  name: Types.DocumentArray<Name>;
};

export type PersonDocument = HydratedDocument<Person, PersonDocumentOverride>;
```

#### Virtual

Dalam Mongoose, **virtual** adalah property yang ada pada dokumen tetapi tidak disimpan secara permanen ke MongoDB. Sebaliknya, nilainya dihitung secara dinamis setiap kali diakses. Virtual biasanya digunakan untuk nilai turunan atau hasil komputasi, seperti menggabungkan field (misalnya, membuat property `fullName` dengan menggabungkan `firstName` dan `lastName`), atau untuk membuat property yang bergantung pada data yang sudah ada di dalam dokumen.

```ts
class Person {
  @Prop()
  firstName: string;

  @Prop()
  lastName: string;

  @Virtual({
    get: function (this: Person) {
      return `${this.firstName} ${this.lastName}`;
    },
  })
  fullName: string;
}
```

> info **Petunjuk** Decorator `@Virtual()` diimpor dari package `@nestjs/mongoose`.

Dalam contoh ini, virtual `fullName` diturunkan dari `firstName` dan `lastName`. Meskipun berperilaku seperti property biasa saat diakses, nilainya tidak pernah disimpan ke dalam dokumen MongoDB.

#### Observabilitas

[NestJS Observe](https://www.observe.nestjs.com/?ref=docs-mongo 'NestJS Observe'), platform observabilitas resmi kami, merekam query Mongoose tanpa konfigurasi tambahan. SDK ini menginstrumentasi driver `mongodb` di balik Mongoose (termasuk salinan bersarang yang dipasang Mongoose saat versinya tidak sesuai), sehingga setiap perintah muncul sebagai span di bawah method provider yang menjalankannya, dan request yang lambat menunjukkan query mana yang sedang ditunggu. Lihat [Query database dan HTTP keluar](/observability/sdk#query-basis-data-dan-http-keluar).

#### Contoh

Contoh yang dapat dijalankan tersedia di [repositori nestjs/nest](https://github.com/nestjs/nest/tree/master/sample/06-mongoose).
