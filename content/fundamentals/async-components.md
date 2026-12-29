### Asynchronous provider

Terkadang dimulainya aplikasi harus ditunda hingga satu atau lebih **tugas asynchronous** selesai. Misalnya, Anda mungkin tidak ingin mulai menerima request sampai koneksi ke basis data berhasil dibuat. Asynchronous provider memungkinkan Anda melakukan hal ini.

Untuk membuatnya, gunakan `async/await` dengan sintaks `useFactory`. Factory mengembalikan `Promise`, dan fungsi factory dapat melakukan `await` pada tugas asynchronous. Nest menunggu penyelesaian promise sebelum menginstansiasi class apa pun yang bergantung pada (menginjeksi) provider tersebut.

```typescript
{
  provide: 'ASYNC_CONNECTION',
  useFactory: async () => {
    const connection = await createConnection(options);
    return connection;
  },
}
```

> info **Petunjuk** Pelajari lebih lanjut mengenai sintaks custom provider di bab [custom provider](/fundamentals/custom-providers).

#### Injeksi

Asynchronous provider diinjeksikan ke komponen lain berdasarkan token-nya, seperti provider lainnya. Pada contoh di atas, Anda akan menggunakan `@Inject('ASYNC_CONNECTION')`.
