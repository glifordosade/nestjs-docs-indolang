### Hot Reload

**Kompilasi TypeScript** memiliki dampak terbesar terhadap waktu bootstrap aplikasi Anda. Dengan [webpack](https://github.com/webpack/webpack) HMR (Hot-Module Replacement), Anda tidak perlu mengompilasi ulang seluruh proyek setiap kali terjadi perubahan. Hal ini secara signifikan mengurangi waktu yang diperlukan untuk membuat instance aplikasi Anda dan mempercepat pengembangan iteratif.

> warning **Peringatan** `webpack` tidak menyalin aset Anda secara otomatis (misalnya, berkas `graphql`) ke folder `dist`. Demikian pula, `webpack` tidak kompatibel dengan path glob statis (misalnya, property `entities` pada `TypeOrmModule`).

> warning **Peringatan** Sejak NestJS v12, builder webpack telah **deprecated** dan Rspack menjadi bundler default untuk monorepo. Panduan ini ditujukan untuk proyek CommonJS berbasis webpack, itulah sebabnya contoh di bawah ini menggunakan `module.hot` dan pemanggilan `bootstrap()` biasa, bukan `await` tingkat atas ESM seperti yang digunakan di bagian lain dokumentasi ini. Untuk proyek baru, sebaiknya gunakan `--builder rspack`.

### Dengan CLI

Jika Anda menggunakan [Nest CLI](/cli/overview), proses konfigurasinya cukup sederhana. CLI membungkus `webpack`, sehingga Anda dapat menggunakan `HotModuleReplacementPlugin`.

#### Instalasi

Pertama, instal package yang diperlukan:

```bash
$ npm i --save-dev webpack-node-externals run-script-webpack-plugin webpack
```

> info **Petunjuk** Jika Anda menggunakan **Yarn Berry** (bukan Yarn klasik), instal package `webpack-pnp-externals` sebagai pengganti `webpack-node-externals`.

#### Konfigurasi

Setelah instalasi selesai, buat berkas `webpack-hmr.config.js` di direktori root aplikasi Anda:

```typescript
const nodeExternals = require('webpack-node-externals');
const { RunScriptWebpackPlugin } = require('run-script-webpack-plugin');

module.exports = function (options, webpack) {
  return {
    ...options,
    entry: ['webpack/hot/poll?100', options.entry],
    externals: [
      nodeExternals({
        allowlist: ['webpack/hot/poll?100'],
      }),
    ],
    plugins: [
      ...options.plugins,
      new webpack.HotModuleReplacementPlugin(),
      new webpack.WatchIgnorePlugin({
        paths: [/\.js$/, /\.d\.ts$/],
      }),
      new RunScriptWebpackPlugin({ name: options.output.filename, autoRestart: false }),
    ],
  };
};
```

> info **Petunjuk** Dengan **Yarn Berry** (bukan Yarn klasik), alih-alih menggunakan `nodeExternals` pada property konfigurasi `externals`, gunakan `WebpackPnpExternals` dari package `webpack-pnp-externals`: `WebpackPnpExternals({{ '{' }} exclude: ['webpack/hot/poll?100'] {{ '}' }})`.

Fungsi ini menerima objek asli yang berisi konfigurasi webpack default sebagai argumen pertama, dan referensi ke package `webpack` yang digunakan oleh Nest CLI sebagai argumen kedua. Fungsi ini mengembalikan konfigurasi webpack yang telah dimodifikasi dengan plugin `HotModuleReplacementPlugin`, `WatchIgnorePlugin`, dan `RunScriptWebpackPlugin`.

#### Hot-Module Replacement

Untuk mengaktifkan **HMR**, buka berkas entri aplikasi (`main.ts`) dan tambahkan instruksi terkait webpack berikut:

```typescript
declare const module: any;

async function bootstrap() {
  if (module.hot?.data?.closePromise) {
    // wait for the previous application instance to fully shut down
    await module.hot.data.closePromise;
  }

  const app = await NestFactory.create(AppModule, {
    forceCloseConnections: !!module.hot,
  });
  await app.listen(process.env.PORT ?? 3000);

  if (module.hot) {
    module.hot.accept();
    module.hot.dispose((data: any) => {
      data.closePromise = app.close();
    });
  }
}
bootstrap();
```

> info **Petunjuk** `app.close()` bersifat async, tetapi webpack tidak menunggu (await) callback `dispose()`. Menyimpan promise yang dikembalikan pada `module.hot.data` memungkinkan instance aplikasi berikutnya menunggunya sebelum melakukan binding ke port kembali, yang (bersama dengan `forceCloseConnections`) mencegah error `EADDRINUSE` saat reload.

Untuk menyederhanakan proses eksekusi, tambahkan skrip ke berkas `package.json` Anda:

```json
"start:dev": "nest build --webpack --webpackPath webpack-hmr.config.js --watch"
```

Kemudian jalankan perintah berikut:

```bash
$ npm run start:dev
```

### Tanpa CLI

Jika Anda tidak menggunakan [Nest CLI](/cli/overview), proses konfigurasinya sedikit lebih rumit dan memerlukan lebih banyak langkah manual.

#### Instalasi

Pertama, instal package yang diperlukan:

```bash
$ npm i --save-dev webpack webpack-cli webpack-node-externals ts-loader@9 run-script-webpack-plugin
```

> info **Petunjuk** Jika Anda menggunakan **Yarn Berry** (bukan Yarn klasik), instal package `webpack-pnp-externals` sebagai pengganti `webpack-node-externals`.

#### Konfigurasi

Setelah instalasi selesai, buat berkas `webpack.config.js` di direktori root aplikasi Anda:

```typescript
const webpack = require('webpack');
const path = require('path');
const nodeExternals = require('webpack-node-externals');
const { RunScriptWebpackPlugin } = require('run-script-webpack-plugin');

module.exports = {
  entry: ['webpack/hot/poll?100', './src/main.ts'],
  target: 'node',
  externals: [
    nodeExternals({
      allowlist: ['webpack/hot/poll?100'],
    }),
  ],
  module: {
    rules: [
      {
        test: /.tsx?$/,
        use: 'ts-loader',
        exclude: /node_modules/,
      },
    ],
  },
  mode: 'development',
  resolve: {
    extensions: ['.tsx', '.ts', '.js'],
  },
  plugins: [new webpack.HotModuleReplacementPlugin(), new RunScriptWebpackPlugin({ name: 'server.js', autoRestart: false })],
  output: {
    path: path.join(__dirname, 'dist'),
    filename: 'server.js',
  },
};
```

> info **Petunjuk** Dengan **Yarn Berry** (bukan Yarn klasik), alih-alih menggunakan `nodeExternals` pada property konfigurasi `externals`, gunakan `WebpackPnpExternals` dari package `webpack-pnp-externals`: `WebpackPnpExternals({{ '{' }} exclude: ['webpack/hot/poll?100'] {{ '}' }})`.

Konfigurasi ini memberi tahu webpack beberapa hal penting tentang aplikasi Anda: lokasi berkas entri, direktori yang menyimpan berkas **hasil kompilasi**, dan loader yang digunakan untuk mengompilasi berkas sumber. Secara umum Anda dapat menggunakan berkas ini apa adanya, meskipun Anda belum sepenuhnya memahami semua opsinya.

#### Hot-Module Replacement

Untuk mengaktifkan **HMR**, buka berkas entri aplikasi (`main.ts`) dan tambahkan instruksi terkait webpack berikut:

```typescript
declare const module: any;

async function bootstrap() {
  if (module.hot?.data?.closePromise) {
    // wait for the previous application instance to fully shut down
    await module.hot.data.closePromise;
  }

  const app = await NestFactory.create(AppModule, {
    forceCloseConnections: !!module.hot,
  });
  await app.listen(process.env.PORT ?? 3000);

  if (module.hot) {
    module.hot.accept();
    module.hot.dispose((data: any) => {
      data.closePromise = app.close();
    });
  }
}
bootstrap();
```

> info **Petunjuk** `app.close()` bersifat async, tetapi webpack tidak menunggu (await) callback `dispose()`. Menyimpan promise yang dikembalikan pada `module.hot.data` memungkinkan instance aplikasi berikutnya menunggunya sebelum melakukan binding ke port kembali, yang (bersama dengan `forceCloseConnections`) mencegah error `EADDRINUSE` saat reload.

Untuk menyederhanakan proses eksekusi, tambahkan skrip ke berkas `package.json` Anda:

```json
"start:dev": "webpack --config webpack.config.js --watch"
```

Kemudian jalankan perintah berikut:

```bash
$ npm run start:dev
```

#### Contoh

Contoh yang berfungsi tersedia di [sampel webpack](https://github.com/nestjs/nest/tree/master/sample/08-webpack) di GitHub.
