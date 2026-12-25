import type { TextLocale } from "./facts.ts";

/**
 * BÖLGE BİLGİLERİ. Yalnız kalıcı ve genel bilinen bilgiler; mesafe, süre ve işletme adı yazılmaz (villaya göre
 * değişir). Anahtar: bölge adının sadeleştirilmiş Türkçesi. "Üzümlü" gibi iki yerde olan adlar üst bölgeyle ayrılır.
 */
export type PlaceNote = Record<TextLocale, [string, ...string[]]>;

export const PLACE_NOTES: Record<string, PlaceNote> = {
  kalkan: {
    de: [
      "Kalkan ist ein kleiner Hafenort an der türkischen Mittelmeerküste, bekannt für seine weißen Häuser, blühende Bougainvilleen und Restaurants mit Blick auf die Bucht. An der Küstenstraße Richtung Kaş liegt der bekannte Kaputaş-Strand.",
      "Weiße Häuser, enge Gassen und ein kleiner Hafen prägen das Bild von Kalkan. Abends füllen sich die Dachterrassen der Restaurants, tagsüber locken die Badebuchten der Umgebung, darunter der Kaputaş-Strand.",
    ],
    tr: [
      "Kalkan; beyaz evleri, begonvilli sokakları ve koya bakan restoranlarıyla tanınan küçük bir liman kasabasıdır. Ünlü Kaputaş Plajı, Kaş yönündeki sahil yolu üzerindedir.",
      "Dar sokakları, beyaz evleri ve küçük limanı Kalkan'ın en bilinen yüzüdür. Akşamları teras restoranları, gündüzleri Kaputaş Plajı ve çevredeki koylar öne çıkar.",
    ],
    en: [
      "Kalkan is a small harbour town on Turkey's Mediterranean coast, known for its white houses, bougainvillea-lined lanes and restaurants overlooking the bay. The well-known Kaputaş beach lies on the coastal road towards Kaş.",
      "White houses, narrow lanes and a small harbour give Kalkan its character. Rooftop restaurants fill up in the evening, while Kaputaş beach and the surrounding bays are the draw by day.",
    ],
  },
  kas: {
    de: [
      "Kaş ist eine entspannte Hafenstadt mit Cafés, kleinen Läden und lykischen Felsengräbern. Der Ort gilt als eines der beliebtesten Tauchziele der Türkei, und direkt gegenüber liegt die griechische Insel Meis.",
      "In Kaş treffen Hafenleben und lykische Geschichte aufeinander. Beliebt sind Tauchgänge, Bootstouren in die Bucht von Kekova und der Ausflug zur gegenüberliegenden griechischen Insel Meis.",
    ],
    tr: [
      "Kaş; kafeleri, küçük dükkânları ve Likya kaya mezarlarıyla sakin bir liman kasabasıdır. Türkiye'nin en sevilen dalış noktalarından biridir ve tam karşısında Yunan adası Meis bulunur.",
      "Kaş'ta liman hayatı ile Likya tarihi iç içedir. Dalış, Kekova tekne turları ve karşıdaki Meis adası en sevilen seçeneklerdir.",
    ],
    en: [
      "Kaş is a relaxed harbour town with cafés, small shops and Lycian rock tombs. It is one of Turkey's favourite diving spots, and the Greek island of Kastellorizo lies right opposite.",
      "Harbour life meets Lycian history in Kaş. Diving, boat trips to Kekova bay and the crossing to the Greek island of Kastellorizo are among the favourites.",
    ],
  },
  patara: {
    de: [
      "Patara ist für seinen rund 18 Kilometer langen Sandstrand bekannt, an dem Meeresschildkröten ihre Eier ablegen. Gleich dahinter liegen die Ruinen der antiken lykischen Stadt.",
      "Ein kilometerlanger Sandstrand, Dünen und die Ruinen einer antiken lykischen Stadt machen Patara zu einem besonderen Ort an der Küste.",
    ],
    tr: [
      "Patara, deniz kaplumbağalarının yumurtladığı yaklaşık 18 kilometrelik kumsalıyla bilinir. Hemen arkasında antik Likya kentinin kalıntıları yer alır.",
      "Kilometrelerce uzanan kumsalı, kumulları ve antik Likya kentinin kalıntıları Patara'yı bu kıyının özel yerlerinden biri yapar.",
    ],
    en: [
      "Patara is known for its sandy beach, around 18 kilometres long, where sea turtles lay their eggs. The ruins of the ancient Lycian city lie just behind it.",
      "Miles of sand, dunes and the ruins of an ancient Lycian city make Patara a special place on this coast.",
    ],
  },
  fethiye: {
    de: [
      "Fethiye ist eine lebendige Hafenstadt mit Promenade, Markt und lykischen Felsengräbern über den Dächern. Von hier starten Bootstouren zu den Inseln der Bucht, und auch die Lagune von Ölüdeniz gehört zur Region.",
      "Hafen, Basar und die lykischen Felsengräber prägen Fethiye. Zu den beliebtesten Ausflügen zählen Bootstouren durch die Inselbucht und die Lagune von Ölüdeniz.",
    ],
    tr: [
      "Fethiye; kordonu, çarşısı ve şehre yukarıdan bakan Likya kaya mezarlarıyla canlı bir liman kentidir. Körfezdeki adalara tekne turları buradan kalkar, Ölüdeniz lagünü de bu bölgededir.",
      "Limanı, çarşısı ve Likya kaya mezarları Fethiye'nin simgeleridir. Adalar tekne turu ve Ölüdeniz lagünü en sevilen geziler arasındadır.",
    ],
    en: [
      "Fethiye is a lively harbour town with a promenade, a market and Lycian rock tombs above the rooftops. Boat trips to the islands in the bay start here, and the Ölüdeniz lagoon belongs to the region too.",
      "The harbour, the bazaar and the Lycian rock tombs define Fethiye. Boat trips around the islands and the Ölüdeniz lagoon are among the most popular outings.",
    ],
  },
  "uzumlu@kalkan": {
    de: [
      "Üzümlü ist ein ruhiges Dorf im grünen Hinterland von Kalkan.",
      "Im Dorf Üzümlü oberhalb der Küste geht es deutlich ruhiger zu als unten am Hafen.",
    ],
    tr: [
      "Üzümlü, Kalkan'ın yeşil iç kesiminde sakin bir köydür.",
      "Kıyının yukarısındaki Üzümlü köyünde hayat, limana göre çok daha sakindir.",
    ],
    en: [
      "Üzümlü is a quiet village in the green hills behind Kalkan.",
      "Up in the village of Üzümlü, life is noticeably calmer than down by the harbour.",
    ],
  },
  "uzumlu@fethiye": {
    de: ["Üzümlü ist ein ursprünglich gebliebenes Dorf in den Hügeln oberhalb von Fethiye."],
    tr: ["Üzümlü, Fethiye'nin yukarısındaki tepelerde dokusunu korumuş bir köydür."],
    en: ["Üzümlü is a village in the hills above Fethiye that has kept its original character."],
  },
  islamlar: {
    de: [
      "İslamlar ist ein Bergdorf oberhalb von Kalkan, bekannt für frische Luft, Quellwasser und seine Forellenrestaurants.",
      "Oben im Bergdorf İslamlar ist es auch im Sommer etwas kühler; die Forellenrestaurants des Dorfes sind weithin bekannt.",
    ],
    tr: [
      "İslamlar; serin havası, kaynak suları ve alabalık restoranlarıyla bilinen, Kalkan'ın yukarısındaki bir dağ köyüdür.",
      "Dağ köyü İslamlar yazın kıyıya göre daha serindir, alabalık restoranlarıyla da tanınır.",
    ],
    en: [
      "İslamlar is a mountain village above Kalkan, known for its fresh air, spring water and trout restaurants.",
      "Up in the mountain village of İslamlar it stays a little cooler in summer, and its trout restaurants are well known.",
    ],
  },
  bezirgan: {
    de: [
      "Bezirgan ist ein Hochlanddorf oberhalb von Kalkan, umgeben von Feldern und Bergen und bekannt für seine alten Getreidespeicher aus Holz.",
    ],
    tr: [
      "Bezirgan; tarlalar ve dağlarla çevrili, eski ahşap tahıl ambarlarıyla bilinen, Kalkan'ın yukarısında bir yayla köyüdür.",
    ],
    en: [
      "Bezirgan is a highland village above Kalkan, surrounded by fields and mountains and known for its old wooden granaries.",
    ],
  },
  saribelen: {
    de: [
      "Sarıbelen ist ein Bergdorf zwischen Kalkan und Kaş, durch das auch der Lykische Weg führt.",
      "Am Lykischen Weg gelegen, ist das Bergdorf Sarıbelen ein guter Ort für alle, die Ruhe und Weite suchen.",
    ],
    tr: [
      "Sarıbelen, Kalkan ile Kaş arasında, Likya Yolu'nun da geçtiği bir dağ köyüdür.",
      "Likya Yolu üzerindeki dağ köyü Sarıbelen, sakinlik ve ferahlık arayanlara göredir.",
    ],
    en: [
      "Sarıbelen is a mountain village between Kalkan and Kaş, and the Lycian Way passes through it.",
      "On the Lycian Way, the mountain village of Sarıbelen suits anyone looking for peace and open space.",
    ],
  },
  yesilkoy: {
    de: ["Yeşilköy liegt zwischen Kalkan und Patara, umgeben von viel Grün."],
    tr: ["Yeşilköy, Kalkan ile Patara arasında, yeşillikler içinde bir köydür."],
    en: ["Yeşilköy lies between Kalkan and Patara, surrounded by greenery."],
  },
  cavdir: {
    de: [
      "Çavdır ist ein ruhiges Dorf im Hinterland, nicht weit von der antiken lykischen Stadt Xanthos.",
    ],
    tr: ["Çavdır, antik Likya kenti Ksanthos'a yakın, iç kesimde sakin bir köydür."],
    en: ["Çavdır is a quiet inland village not far from the ancient Lycian city of Xanthos."],
  },
  caykoy: {
    de: ["Çayköy ist ein kleines, ländliches Dorf im Hinterland der Küste."],
    tr: ["Çayköy, kıyının gerisinde küçük ve sakin bir köydür."],
    en: ["Çayköy is a small rural village set back from the coast."],
  },
  "cukurbag yarimadasi": {
    de: [
      "Die Halbinsel Çukurbağ schiebt sich bei Kaş ins Meer hinaus, mit Blick auf Buchten und die Insel Meis.",
    ],
    tr: ["Çukurbağ Yarımadası, Kaş'tan denize uzanır; koylara ve Meis adasına bakar."],
    en: [
      "The Çukurbağ peninsula reaches out into the sea at Kaş, looking towards bays and the island of Kastellorizo.",
    ],
  },
  oludeniz: {
    de: [
      "Ölüdeniz ist für seine türkisblaue Lagune weltbekannt; über dem Strand schweben Gleitschirme vom Berg Babadağ herab.",
    ],
    tr: [
      "Ölüdeniz, turkuaz lagünüyle dünyaca tanınır; Babadağ'dan havalanan yamaç paraşütleri kumsalın üzerinde süzülür.",
    ],
    en: [
      "Ölüdeniz is world-famous for its turquoise lagoon, with paragliders drifting down from Mount Babadağ above the beach.",
    ],
  },
  gocek: {
    de: [
      "Göcek ist ein gepflegter Hafenort mit Marinas und Ausgangspunkt für Bootstouren in die Buchten.",
    ],
    tr: [
      "Göcek, marinalarıyla tanınan bakımlı bir liman beldesidir ve koylara tekne turlarının çıkış noktasıdır.",
    ],
    en: [
      "Göcek is a well-kept harbour town with marinas and the starting point for boat trips to the bays.",
    ],
  },
  kayakoy: {
    de: [
      "Kayaköy ist für sein verlassenes griechisches Dorf mit Hunderten von Steinhäusern am Hang bekannt.",
    ],
    tr: ["Kayaköy, yamaçtaki yüzlerce taş evden oluşan terk edilmiş eski Rum köyüyle bilinir."],
    en: [
      "Kayaköy is known for its abandoned Greek village of hundreds of stone houses on the hillside.",
    ],
  },
  hisaronu: {
    de: ["Hisarönü ist ein lebhafter Ferienort mit Restaurants und Bars oberhalb von Ölüdeniz."],
    tr: [
      "Hisarönü, Ölüdeniz'in üst tarafında restoranları ve barlarıyla hareketli bir tatil yeridir.",
    ],
    en: ["Hisarönü is a lively holiday resort with restaurants and bars above Ölüdeniz."],
  },
  faralya: {
    de: ["Faralya liegt hoch über dem Meer am Lykischen Weg, oberhalb des Schmetterlingstals."],
    tr: [
      "Faralya, Kelebekler Vadisi'nin üzerinde, Likya Yolu boyunca denize yüksekten bakan bir köydür.",
    ],
    en: ["Faralya sits high above the sea on the Lycian Way, overlooking Butterfly Valley."],
  },
  saklikent: {
    de: [
      "Saklıkent ist für seine tief eingeschnittene Schlucht mit eiskaltem Gebirgswasser bekannt.",
    ],
    tr: ["Saklıkent, buz gibi dağ suyunun aktığı derin kanyonuyla bilinir."],
    en: ["Saklıkent is known for its deep gorge with ice-cold mountain water."],
  },
  calis: {
    de: ["Çalış ist für seinen langen Strand und die Sonnenuntergänge über der Bucht beliebt."],
    tr: ["Çalış, uzun sahili ve körfezdeki gün batımıyla sevilir."],
    en: ["Çalış is popular for its long beach and the sunsets over the bay."],
  },
  demre: {
    de: ["Demre ist für die Ruinen von Myra und die Kirche des heiligen Nikolaus bekannt."],
    tr: ["Demre, Myra antik kenti ve Aziz Nikolaos Kilisesi ile bilinir."],
    en: ["Demre is known for the ruins of Myra and the Church of St Nicholas."],
  },
  bodrum: {
    de: ["Bodrum verbindet weiße Häuser, Jachthafen und die mächtige Kreuzritterburg am Wasser."],
    tr: ["Bodrum; beyaz evleri, marinası ve deniz kıyısındaki kalesiyle tanınır."],
    en: ["Bodrum combines white houses, a marina and the great crusader castle on the waterfront."],
  },
};
