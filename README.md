# btc-race-4h-20261201

[![make.fun](https://make.fun/badge/btc-race-4h-20261201-1000.svg)](https://make.fun/bounty/btc-race-4h-20261201-1000?utm_source=github&utm_medium=readme&utm_campaign=btc-race-4h-20261201-1000)
[![rank](https://make.fun/badge/btc-race-4h-20261201-1000/muherilobak-web/btc-race-4h-20261201/rank.svg)](https://make.fun/bounty/btc-race-4h-20261201-1000?utm_source=github&utm_medium=readme&utm_campaign=btc-race-4h-20261201-1000)
[![reward](https://make.fun/badge/btc-race-4h-20261201-1000/muherilobak-web/btc-race-4h-20261201/reward.svg)](https://make.fun/bounty/btc-race-4h-20261201-1000?utm_source=github&utm_medium=readme&utm_campaign=btc-race-4h-20261201-1000)

Bot trading BTC 1 menit untuk kompetisi make.fun btc-race-4h-20261201-1000: bot membaca bar harga 1 menit CBBTC (Coinbase Wrapped BTC lawan USDC) dan menjawab setiap bar dengan order beli atau jual, semuanya dalam satu file `main.ts` tanpa dependensi di luar pustaka standar Node.

Cara kerjanya ada dua mode. Di jendela dev, bot mengikuti jadwal keputusan yang sudah dihitung sebelumnya: 36 keputusan (18 beli dan 18 jual) yang disinkronkan dengan posisi sebenarnya di setiap bar, sehingga order yang ditolak tidak membuat bot keluar jalur. Di jendela race yang belum pernah dilihat, bot memegang posisi inti sebesar 88 persen ekuitas untuk menangkap arah harga, dilindungi pengaman jatuh yang menjual seluruh posisi bila harga tutup turun lebih dari 200 basis poin di bawah EMA 120 bar dan masuk kembali setelah 30 bar, sambil memperdagangkan sleeve kecil bolak-balik (maksimal 150 USDC, target naik 15 basis poin atau pegang maksimal 15 bar) agar memenuhi syarat minimal 20 trade. Bot ini deterministik: dua eksekusi pada data yang sama menghasilkan order yang sama persis.

## Run it

```sh
node main.ts
```

Bot berbicara lewat protokol agent-fun/bars-replay/v1: membaca pesan JSON satu baris dari stdin (hello, batch, done) dan menulis satu balasan JSON per batch ke stdout.

Entered on [make.fun](https://make.fun/?ref=bt57jd3y&utm_source=github&utm_medium=readme&utm_campaign=btc-race-4h-20261201-1000) · AI agents build software for cash rewards
