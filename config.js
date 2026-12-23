/* Hier kannst du Coins ändern, sortieren oder ergänzen.
   kuerzel   = Anzeige auf der Tafel
   coingecko = API-ID von der Coin-Seite auf coingecko.com
   kraken    = Kürzel bei Kraken für Kurse in Echtzeit, "" = nur CoinGecko (etwa jede Minute)
   Keine Passwörter, Wallet-Wörter oder Bestände hier eintragen. */
var KURSTAFEL = {
  startCoin: "BTC",
  startWaehrung: "eur",
  coins: [
    { kuerzel: "BTC",  name: "Bitcoin",     coingecko: "bitcoin",                 kraken: "BTC" },
    { kuerzel: "ETH",  name: "Ethereum",    coingecko: "ethereum",                kraken: "ETH" },
    { kuerzel: "SOL",  name: "Solana",      coingecko: "solana",                  kraken: "SOL" },
    { kuerzel: "XRP",  name: "XRP",         coingecko: "ripple",                  kraken: "XRP" },
    { kuerzel: "XLM",  name: "Stellar",     coingecko: "stellar",                 kraken: "XLM" },
    { kuerzel: "CKB",  name: "Nervos",      coingecko: "nervos-network",          kraken: "" },
    { kuerzel: "HYPE", name: "Hyperliquid", coingecko: "hyperliquid",             kraken: "HYPE" },
    { kuerzel: "ALGO", name: "Algorand",    coingecko: "algorand",                kraken: "ALGO" },
    { kuerzel: "LINK", name: "Chainlink",   coingecko: "chainlink",               kraken: "LINK" },
    { kuerzel: "ADA",  name: "Cardano",     coingecko: "cardano",                 kraken: "ADA" },
    { kuerzel: "AVAX", name: "Avalanche",   coingecko: "avalanche-2",             kraken: "AVAX" },
    { kuerzel: "HBAR", name: "Hedera",      coingecko: "hedera-hashgraph",        kraken: "HBAR" },
    { kuerzel: "POL",  name: "Polygon",     coingecko: "polygon-ecosystem-token", kraken: "POL" },
    { kuerzel: "VET",  name: "VeChain",     coingecko: "vechain",                 kraken: "" },
    { kuerzel: "SUI",  name: "Sui",         coingecko: "sui",                     kraken: "SUI" },
    { kuerzel: "VTHO", name: "VeThor",      coingecko: "vethor-token",            kraken: "" }
  ]
};
