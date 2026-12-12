// dev/magyx-scent-quiz.json (English) -> one native copy per tryscent.co market: .sv.json (Sweden), .da.json (Denmark), .fi.json (Finland).
// Refs, logic, images and product ids stay identical, so every copy scores and recommends exactly like the source.
// Scent profile names (Midnight Velvet, ...) are proper names and stay in English on purpose.
// usage: node dev/magyx-scent-quiz.translate.cjs   (fails on any line without a translation)
const fs = require("fs");
const path = require("path");

const PROFILES = ["Midnight Velvet", "Amber Silk", "Sugar Flame", "Cashmere Crush", "White Garden", "Petal Haze", "Citrus Spark", "Sunday Bloom", "Black Ember", "Silver Tailor", "Night Drive", "Open Water"];
const SAME = ["Under 25", "25-34", "35-44", "45-54", "55+"]; // identical in every language

// [english, swedish, danish, finnish]
const ROWS = [
  ["Who are we finding a scent for?", "Vem letar vi en doft åt?", "Hvem finder vi en duft til?", "Kenelle etsimme tuoksua?"],
  ["Feminine", "Feminin", "Feminin", "Feminiininen"],
  ["Masculine", "Maskulin", "Maskulin", "Maskuliininen"],
  ["Are you open to unisex scents?", "Är du öppen för unisexdofter?", "Er du åben for unisex-dufte?", "Sopivatko unisex-tuoksut sinulle?"],
  ["Yes, include unisex", "Ja, ta med unisex", "Ja, medtag unisex", "Kyllä, myös unisex"],
  ["Feminine only", "Bara feminina", "Kun feminine", "Vain feminiiniset"],
  ["Masculine only", "Bara maskulina", "Kun maskuline", "Vain maskuliiniset"],
  ["Which scents do you usually reach for?", "Vilka dofter brukar du välja?", "Hvilke dufte vælger du normalt?", "Millaisia tuoksuja valitset yleensä?"],
  ["Warm", "Varma", "Varme", "Lämpimiä"],
  ["Fresh", "Fräscha", "Friske", "Raikkaita"],
  ["Refined", "Förfinade", "Raffinerede", "Hienostuneita"],
  ["What mood do you want to set?", "Vilken stämning vill du skapa?", "Hvilken stemning vil du skabe?", "Millaisen tunnelman haluat luoda?"],
  ["Elegant", "Elegant", "Elegant", "Elegantti"],
  ["Playful", "Lekfull", "Legende", "Leikkisä"],
  ["Dark", "Mörk", "Mørk", "Tumma"],
  ["Light", "Ljus", "Let", "Kevyt"],
  ["How loud should your scent be?", "Hur mycket ska din doft märkas?", "Hvor meget skal din duft fylde?", "Kuinka voimakas tuoksusi saa olla?"],
  ["Bold", "Kraftfull", "Kraftig", "Voimakas"],
  ["Soft", "Mjuk", "Blød", "Pehmeä"],
  ["Clean", "Ren", "Ren", "Puhdas"],
  ["How do you wear fragrance?", "Hur använder du parfym?", "Hvordan bruger du parfume?", "Miten käytät tuoksuja?"],
  ["I switch it up", "Jag varierar", "Jeg skifter ofte", "Vaihtelen tuoksuja"],
  ["One signature scent", "En signaturdoft", "Én signaturduft", "Yksi tunnustuoksu"],
  ["How old are you?", "Hur gammal är du?", "Hvor gammel er du?", "Kuinka vanha olet?"],
  ["It helps us tune your recommendations.", "Det hjälper oss att finjustera dina rekommendationer.", "Det hjælper os med at finjustere dine anbefalinger.", "Se auttaa meitä hiomaan suosituksiasi."],
  ["Prefer not to say", "Vill inte uppge", "Vil helst ikke oplyse", "En halua kertoa"],
  ["How do you want your scent to make you feel?", "Hur vill du känna dig när du bär din doft?", "Hvordan skal din duft få dig til at føle dig?", "Millaisen olon haluat tuoksusi antavan?"],
  ["Outgoing & adventurous", "Utåtriktad & äventyrlig", "Udadvendt & eventyrlysten", "Ulospäinsuuntautunut & seikkailunhaluinen"],
  ["Sensual & chic", "Sensuell & chic", "Sensuel & chic", "Aistikas & tyylikäs"],
  ["Playful & flirty", "Lekfull & flörtig", "Legesyg & flirtende", "Leikkisä & flirttaileva"],
  ["Sexy & mysterious", "Sexig & mystisk", "Sexet & mystisk", "Seksikäs & salaperäinen"],
  ["Relaxed & easy", "Avslappnad & enkel", "Afslappet & ligetil", "Rento & helppo"],
  ["Easy-going & casual", "Lättsam & vardaglig", "Ubekymret & hverdagsagtig", "Huoleton & arkinen"],
  ["Confident & sensual", "Självsäker & sensuell", "Selvsikker & sensuel", "Itsevarma & aistikas"],
  ["Fresh & clean", "Fräsch & ren", "Frisk & ren", "Raikas & puhdas"],
  ["Classic & timeless", "Klassisk & tidlös", "Klassisk & tidløs", "Klassinen & ajaton"],
  ["Pick up to 3 notes you love", "Välj upp till 3 noter du älskar", "Vælg op til 3 noter, du elsker", "Valitse enintään 3 lempinuottia"],
  ["Not sure? Skip it. We'll still find your match.", "Osäker? Hoppa över. Vi hittar din match ändå.", "I tvivl? Spring over. Vi finder stadig dit match.", "Etkö ole varma? Ohita. Löydämme silti sopivan tuoksun."],
  ["Vanilla", "Vanilj", "Vanilje", "Vanilja"],
  ["Amber", "Amber", "Amber", "Ambra"],
  ["Musk", "Mysk", "Moskus", "Myski"],
  ["Tonka", "Tonka", "Tonka", "Tonka"],
  ["Spices", "Kryddor", "Krydderier", "Mausteet"],
  ["Smoky / Incense", "Rökig / Rökelse", "Røget / Røgelse", "Savuinen / Suitsuke"],
  ["Oud", "Oud", "Oud", "Oud"],
  ["Sandalwood", "Sandelträ", "Sandeltræ", "Santelipuu"],
  ["Cedar", "Ceder", "Cedertræ", "Seetri"],
  ["Vetiver", "Vetiver", "Vetiver", "Vetiveria"],
  ["Patchouli", "Patchouli", "Patchouli", "Patsuli"],
  ["White florals (jasmine, tuberose)", "Vita blommor (jasmin, tuberos)", "Hvide blomster (jasmin, tuberose)", "Valkoiset kukat (jasmiini, tuberoosi)"],
  ["Rose & iris", "Ros & iris", "Rose & iris", "Ruusu & iiris"],
  ["Watery florals (lotus, lily)", "Vattniga blommor (lotus, lilja)", "Vandige blomster (lotus, lilje)", "Vetiset kukat (lootus, lilja)"],
  ["Citrus", "Citrus", "Citrus", "Sitrus"],
  ["Sea / Aquatic", "Hav / Akvatisk", "Hav / Akvatisk", "Meri / Akvaattinen"],
  ["Green (fig, tea, leaves)", "Gröna (fikon, te, blad)", "Grønne (figen, te, blade)", "Vihreät (viikuna, tee, lehdet)"],
  ["Lavender & herbs", "Lavendel & örter", "Lavendel & urter", "Laventeli & yrtit"],
  ["Berries", "Bär", "Bær", "Marjat"],
  ["Peach & plum", "Persika & plommon", "Fersken & blomme", "Persikka & luumu"],
  ["Apple & pear", "Äpple & päron", "Æble & pære", "Omena & päärynä"],
  ["Tropical fruit", "Tropisk frukt", "Tropisk frugt", "Trooppiset hedelmät"],
  ["Pick up to 3.", "Välj upp till 3.", "Vælg op til 3.", "Valitse enintään 3."],
  ["Continue", "Fortsätt", "Fortsæt", "Jatka"],
  ["Results", "Resultat", "Resultater", "Tulokset"],
  ["Warm, deep & daring", "Varm, djup & vågad", "Varm, dyb & dristig", "Lämmin, syvä & rohkea"],
  ["You wear scent like a statement. Smoky woods, dark spice and rich florals that linger in a room long after you've left it.",
    "Du bär doft som ett statement. Rökiga träslag, mörka kryddor och fylliga blommor som dröjer sig kvar i rummet långt efter att du har gått.",
    "Du bærer duft som et statement. Røgede træsorter, mørke krydderier og fyldige blomster, der hænger i rummet længe efter, du er gået.",
    "Käytät tuoksua kuin julistusta. Savuisia puita, tummia mausteita ja täyteläisiä kukkia, jotka viipyvät huoneessa kauan lähtösi jälkeen."],
  ["Evening · Statement · Long-lasting", "Kväll · Statement · Långvarig", "Aften · Statement · Langtidsholdbar", "Ilta · Näyttävä · Pitkäkestoinen"],
  ["Sweet, polished & sensual", "Söt, polerad & sensuell", "Sød, poleret & sensuel", "Makea, viimeistelty & aistikas"],
  ["Elegant but never loud. Soft amber, creamy florals and a warm vanilla finish that people notice when they lean in.",
    "Elegant men aldrig påträngande. Mjuk amber, krämiga blommor och en varm vaniljton som märks när någon kommer nära.",
    "Elegant, men aldrig påtrængende. Blød amber, cremede blomster og en varm vaniljeafslutning, som folk bemærker, når de kommer tæt på.",
    "Elegantti mutta ei koskaan liian voimakas. Pehmeää ambraa, kermaisia kukkia ja lämmin vaniljainen loppu, jonka huomaa vasta läheltä."],
  ["Date night · Elegant · Skin-close", "Dejtkväll · Elegant · Hudnära", "Dateaften · Elegant · Hudnær", "Treffi-ilta · Elegantti · Ihonläheinen"],
  ["Warm, sweet & addictive", "Varm, söt & beroendeframkallande", "Varm, sød & vanedannende", "Lämmin, makea & koukuttava"],
  ["Fun with a bite. Caramel, vanilla and juicy fruit wrapped in warm spice, the kind of scent people keep asking about.",
    "Lekfull med udd. Karamell, vanilj och saftig frukt inbäddat i varma kryddor, en doft som folk hela tiden frågar om.",
    "Sjov med bid. Karamel, vanilje og saftig frugt pakket ind i varme krydderier, den slags duft folk bliver ved med at spørge til.",
    "Hauska ja särmikäs. Karamellia, vaniljaa ja mehukkaita hedelmiä lämpimien mausteiden kääreessä, tuoksu, josta kysytään yhä uudelleen."],
  ["Night out · Sweet · Compliment magnet", "Utekväll · Söt · Komplimangmagnet", "I byen · Sød · Komplimentmagnet", "Ilta kaupungilla · Makea · Kehumagneetti"],
  ["Creamy, cozy & comforting", "Krämig, mysig & trygg", "Cremet, hyggelig & trøstende", "Kermainen, kodikas & lohdullinen"],
  ["Your scent is a soft sweater. Vanilla, tonka and musk with a touch of fruit, sweet but never sticky.",
    "Din doft är som en mjuk tröja. Vanilj, tonka och mysk med en touch av frukt, söt men aldrig kladdig.",
    "Din duft er en blød sweater. Vanilje, tonka og moskus med et strejf af frugt, sød men aldrig klistret.",
    "Tuoksusi on kuin pehmeä neule. Vaniljaa, tonkaa ja myskiä ripauksella hedelmää, makea mutta ei koskaan tahmea."],
  ["Everyday · Cozy · Sweet", "Vardag · Mysig · Söt", "Hverdag · Hyggelig · Sød", "Arki · Kodikas · Makea"],
  ["Fresh, elegant & floral", "Fräsch, elegant & blommig", "Frisk, elegant & blomstret", "Raikas, elegantti & kukkainen"],
  ["Clean and confident. Jasmine, orange blossom and sparkling citrus that feel expensive from the first spray.",
    "Ren och självsäker. Jasmin, apelsinblom och sprudlande citrus som känns lyxig från första sprayen.",
    "Ren og selvsikker. Jasmin, appelsinblomst og sprudlende citrus, der føles eksklusiv fra første pust.",
    "Puhdas ja itsevarma. Jasmiinia, appelsiininkukkaa ja kuplivaa sitrusta, joka tuntuu ylelliseltä ensimmäisestä suihkauksesta."],
  ["Office · Elegant · Floral", "Kontor · Elegant · Blommig", "Kontor · Elegant · Blomstret", "Toimisto · Elegantti · Kukkainen"],
  ["Soft, creamy & floral", "Mjuk, krämig & blommig", "Blød, cremet & blomstret", "Pehmeä, kermainen & kukkainen"],
  ["Quietly beautiful. Rose, iris and soft musk with a creamy base, the scent of clean skin and fresh flowers.",
    "Stillsamt vacker. Ros, iris och mjuk mysk på en krämig bas, doften av ren hud och färska blommor.",
    "Stilfærdigt smuk. Rose, iris og blød moskus på en cremet base, duften af ren hud og friske blomster.",
    "Hiljaisen kaunis. Ruusua, iiristä ja pehmeää myskiä kermaisella pohjalla, puhtaan ihon ja tuoreiden kukkien tuoksu."],
  ["Daytime · Soft · Floral", "Dagtid · Mjuk · Blommig", "Dagtimer · Blød · Blomstret", "Päivä · Pehmeä · Kukkainen"],
  ["Juicy, bright & vibrant", "Saftig, ljus & livfull", "Saftig, lys & livlig", "Mehukas, kirkas & eloisa"],
  ["Pure energy in a bottle. Juicy fruit, zesty citrus and bright florals that make every day feel like summer.",
    "Ren energi på flaska. Saftig frukt, syrlig citrus och strålande blommor som får varje dag att kännas som sommar.",
    "Ren energi på flaske. Saftig frugt, syrlig citrus og strålende blomster, der får hver dag til at føles som sommer.",
    "Puhdasta energiaa pullossa. Mehukkaita hedelmiä, kirpeää sitrusta ja säihkyviä kukkia, jotka saavat jokaisen päivän tuntumaan kesältä."],
  ["Summer · Vibrant · Fun", "Sommar · Livfull · Rolig", "Sommer · Livlig · Sjov", "Kesä · Eloisa · Hauska"],
  ["Fresh, lush & easy-going", "Fräsch, frodig & lättsam", "Frisk, frodig & ubekymret", "Raikas, rehevä & huoleton"],
  ["Easy to wear, easy to love. Soft petals, green leaves and a squeeze of citrus for slow mornings and sunny afternoons.",
    "Lätt att bära, lätt att älska. Mjuka kronblad, gröna blad och en skvätt citrus för lugna morgnar och soliga eftermiddagar.",
    "Let at bære, let at elske. Bløde kronblade, grønne blade og et skvæt citrus til langsomme morgener og solrige eftermiddage.",
    "Helppo käyttää, helppo rakastaa. Pehmeitä terälehtiä, vihreitä lehtiä ja tilkka sitrusta hitaisiin aamuihin ja aurinkoisiin iltapäiviin."],
  ["Everyday · Light · Fresh", "Vardag · Lätt · Fräsch", "Hverdag · Let · Frisk", "Arki · Kevyt · Raikas"],
  ["Dark, smoky & assertive", "Mörk, rökig & bestämd", "Mørk, røget & bestemt", "Tumma, savuinen & määrätietoinen"],
  ["You don't follow the room, you set its tone. Smoky woods, leather and dark spice with real presence.",
    "Du följer inte stämningen i rummet, du sätter den. Rökiga träslag, läder och mörka kryddor med verklig närvaro.",
    "Du følger ikke stemningen i rummet, du sætter den. Røgede træsorter, læder og mørke krydderier med ægte nærvær.",
    "Et seuraa huoneen tunnelmaa, vaan luot sen. Savuisia puita, nahkaa ja tummia mausteita, joissa on todellista läsnäoloa."],
  ["Fresh, refined & sharp", "Fräsch, förfinad & skarp", "Frisk, raffineret & skarp", "Raikas, hienostunut & terävä"],
  ["Clean lines and quiet confidence. Aromatic herbs, cool woods and a hint of sea air that work from the office to dinner.",
    "Rena linjer och tyst självförtroende. Aromatiska örter, svala träslag och en aning havsluft som fungerar från kontoret till middagen.",
    "Rene linjer og stille selvtillid. Aromatiske urter, kølige træsorter og et strejf af havluft, der fungerer fra kontoret til middagen.",
    "Selkeät linjat ja hiljainen itsevarmuus. Aromaattisia yrttejä, viileitä puita ja ripaus meri-ilmaa, jotka sopivat toimistolta illalliselle."],
  ["Office · Refined · Versatile", "Kontor · Förfinad · Mångsidig", "Kontor · Raffineret · Alsidig", "Toimisto · Hienostunut · Monipuolinen"],
  ["Sweet, warm & magnetic", "Söt, varm & magnetisk", "Sød, varm & magnetisk", "Makea, lämmin & magneettinen"],
  ["Easy charm with a warm finish. Tonka, spice and creamy woods that pull people in a little closer.",
    "Lättsam charm med en varm avslutning. Tonka, kryddor och krämiga träslag som drar folk lite närmare.",
    "Ubesværet charme med en varm afslutning. Tonka, krydderier og cremede træsorter, der trækker folk lidt tættere på.",
    "Vaivatonta charmia lämpimällä loppusoinnulla. Tonkaa, mausteita ja kermaisia puita, jotka vetävät ihmisiä hieman lähemmäs."],
  ["Date night · Warm · Magnetic", "Dejtkväll · Varm · Magnetisk", "Dateaften · Varm · Magnetisk", "Treffi-ilta · Lämmin · Magneettinen"],
  ["Crisp, clean & effortless", "Krispig, ren & enkel", "Sprød, ren & ubesværet", "Kirpeä, puhdas & vaivaton"],
  ["Fresh out of the shower, every time. Citrus, sea air and lavender for the gym, the office and everything in between.",
    "Nyduschad, varje gång. Citrus, havsluft och lavendel för gymmet, kontoret och allt däremellan.",
    "Frisk fra badet, hver gang. Citrus, havluft og lavendel til fitnesscentret, kontoret og alt derimellem.",
    "Kuin suoraan suihkusta, joka kerta. Sitrusta, meri-ilmaa ja laventelia salille, toimistoon ja kaikkeen siltä väliltä."],
  ["Everyday · Fresh · Sporty", "Vardag · Fräsch · Sportig", "Hverdag · Frisk · Sporty", "Arki · Raikas · Sporttinen"],
  ["Your 6 scents", "Dina 6 dofter", "Dine 6 dufte", "Sinun 6 tuoksuasi"],
  ["Six scents in your profile, with room to switch it up.", "Sex dofter i din profil, så att du kan variera.", "Seks dufte i din profil, så du kan skifte mellem dem.", "Kuusi tuoksua profiilissasi, joten voit vaihdella."],
  // answer cards: second line (description) and the longer line on wide screens (body)
  ["Florals, sweet warmth, soft musks", "Blommor, söt värme, mjuk mysk", "Blomster, sød varme, blød moskus", "Kukkia, makeaa lämpöä, pehmeää myskiä"],
  ["Woods, spice, fresh citrus and sea air", "Träslag, kryddor, frisk citrus och havsluft", "Træsorter, krydderier, frisk citrus og havluft", "Puuta, mausteita, raikasta sitrusta ja meri-ilmaa"],
  ["More scents to choose from, including ones made for everyone", "Fler dofter att välja bland, även sådana som passar alla", "Flere dufte at vælge imellem, også dem, der passer til alle", "Enemmän tuoksuja valittavaksi, myös kaikille sopivia"],
  ["Keep my picks strictly feminine", "Bara feminina dofter för mig", "Kun feminine dufte til mig", "Vain feminiinisiä tuoksuja minulle"],
  ["Keep my picks strictly masculine", "Bara maskulina dofter för mig", "Kun maskuline dufte til mig", "Vain maskuliinisia tuoksuja minulle"],
  ["Cozy, sensual scents with depth", "Mysiga, sensuella dofter med djup", "Hyggelige, sensuelle dufte med dybde", "Kodikkaita, aistikkaita tuoksuja, joissa on syvyyttä"],
  ["Rich florals, creamy woods and soft sweetness that stay close all day.", "Fylliga blommor, krämiga träslag och mjuk sötma som stannar nära hela dagen.", "Fyldige blomster, cremede træsorter og blød sødme, der bliver tæt på hele dagen.", "Täyteläisiä kukkia, kermaisia puita ja pehmeää makeutta, jotka pysyvät lähellä koko päivän."],
  ["Bright, light and easy to love", "Ljusa, lätta och lätta att älska", "Lyse, lette og nemme at elske", "Kirkkaita, kevyitä ja helppoja rakastaa"],
  ["Sparkling citrus, soft petals and green notes that feel like clean air.", "Sprudlande citrus, mjuka kronblad och gröna toner som känns som frisk luft.", "Sprudlende citrus, bløde kronblade og grønne noter, der føles som frisk luft.", "Kuplivaa sitrusta, pehmeitä terälehtiä ja vihreitä vivahteita, jotka tuntuvat raikkaalta ilmalta."],
  ["Layered, balanced, grown-up", "Mångbottnade, balanserade, vuxna", "Lagdelte, afbalancerede, voksne", "Kerroksellisia, tasapainoisia, aikuisia"],
  ["Warm spice, smooth woods and a touch of sweetness.", "Varma kryddor, mjuka träslag och en touch av sötma.", "Varme krydderier, bløde træsorter og et strejf af sødme.", "Lämpimiä mausteita, pehmeitä puita ja ripaus makeutta."],
  ["Clean, easy-going, no effort", "Rena, lättsamma, helt utan ansträngning", "Rene, ubesværede, helt uden anstrengelse", "Puhtaita, huolettomia, vaivattomia"],
  ["Bright citrus, cool herbs and sea air for every day.", "Klar citrus, svala örter och havsluft för varje dag.", "Klar citrus, kølige urter og havluft til hver dag.", "Kirkasta sitrusta, viileitä yrttejä ja meri-ilmaa joka päivään."],
  ["Polished, layered and grown-up", "Polerad, mångbottnad och vuxen", "Poleret, lagdelt og voksen", "Viimeistelty, kerroksellinen ja aikuinen"],
  ["Balanced compositions with rich notes that feel expensive.", "Balanserade kompositioner med fylliga toner som känns exklusiva.", "Afbalancerede kompositioner med fyldige noter, der føles eksklusive.", "Tasapainoisia koostumuksia täyteläisin vivahtein, jotka tuntuvat ylellisiltä."],
  ["Fun, light and carefree", "Rolig, lätt och sorglös", "Sjov, let og ubekymret", "Hauska, kevyt ja huoleton"],
  ["Easy, happy scents that feel like a good day.", "Enkla, glada dofter som känns som en bra dag.", "Lette, glade dufte, der føles som en god dag.", "Helppoja, iloisia tuoksuja, jotka tuntuvat hyvältä päivältä."],
  ["Deep, mysterious, magnetic", "Djup, mystisk, magnetisk", "Dyb, mystisk, magnetisk", "Syvä, salaperäinen, magneettinen"],
  ["Smoky woods, spice and leather that get noticed.", "Rökiga träslag, kryddor och läder som märks.", "Røgede træsorter, krydderier og læder, der bliver bemærket.", "Savuisia puita, mausteita ja nahkaa, jotka huomataan."],
  ["Subtle, fresh, effortless", "Diskret, fräsch, enkel", "Diskret, frisk, ubesværet", "Hienovarainen, raikas, vaivaton"],
  ["Crisp woods and fresh air that never feel like too much.", "Krispiga träslag och frisk luft som aldrig blir för mycket.", "Sprøde træsorter og frisk luft, der aldrig bliver for meget.", "Raikkaita puita ja raitista ilmaa, jotka eivät koskaan tunnu liialta."],
  ["Strong, memorable, turns heads", "Stark, minnesvärd, får folk att vända sig om", "Stærk, mindeværdig, får folk til at vende sig om", "Voimakas, mieleenpainuva, kääntää päitä"],
  ["For when you want people to ask what you're wearing.", "För när du vill att folk ska fråga vilken doft du bär.", "Til når du vil have, at folk spørger, hvilken duft du bærer.", "Kun haluat, että sinulta kysytään, mikä tuoksu sinulla on."],
  ["Close, comforting, sweet", "Nära, trygg, söt", "Tæt, trøstende, sød", "Läheinen, lohdullinen, makea"],
  ["A gentle cloud that feels like your own skin, only better.", "Ett mjukt moln som känns som din egen hud, fast bättre.", "En blid sky, der føles som din egen hud, bare bedre.", "Hellä pilvi, joka tuntuu omalta iholtasi, vain paremmalta."],
  ["Sweet, spicy, with depth", "Söt, kryddig, med djup", "Sød, krydret, med dybde", "Makea, mausteinen, syvä"],
  ["Tonka, warm spice and creamy woods for evenings and dates.", "Tonka, varma kryddor och krämiga träslag för kvällar och dejter.", "Tonka, varme krydderier og cremede træsorter til aftener og dates.", "Tonkaa, lämpimiä mausteita ja kermaisia puita iltoihin ja treffeille."],
  ["Crisp, cool, energizing", "Krispig, sval, uppiggande", "Sprød, kølig, opkvikkende", "Raikas, viileä, piristävä"],
  ["Citrus, lavender and marine notes for the office and the gym.", "Citrus, lavendel och marina toner för kontoret och gymmet.", "Citrus, lavendel og marine noter til kontoret og fitnesscentret.", "Sitrusta, laventelia ja merellisiä vivahteita toimistoon ja salille."],
  ["A different scent for every mood and plan", "En ny doft för varje humör och tillfälle", "En ny duft til hvert humør og hver plan", "Eri tuoksu jokaiseen tunnelmaan ja menoon"],
  ["We'll build you a varied wardrobe of six.", "Vi sätter ihop en varierad garderob med sex dofter.", "Vi sammensætter en varieret garderobe med seks dufte.", "Kokoamme sinulle monipuolisen kuuden tuoksun valikoiman."],
  ["One go-to, every single day", "En favorit, varje dag", "Én favorit, hver eneste dag", "Yksi suosikki, joka ikinen päivä"],
  ["We'll find your signature and five close cousins.", "Vi hittar din signaturdoft och fem nära släktingar.", "Vi finder din signaturduft og fem nære slægtninge.", "Löydämme tunnustuoksusi ja viisi sen läheistä sukulaista."],
];

// Storefront UI strings (compass.js DEFAULTS keys), read from def.content. The second line of each = the magyx look's screens.
const UI = {
  sv: { next: "Nästa", x_complete: "{{percent}}% klart", add_to_cart: "Lägg i varukorgen", sold_out: "Slutsåld", retake_quiz: "Gör om quizet",
    proceed_to_cart: "Till varukorgen", bundle_cta: "Få alla {{count}} i paketet", proceed_to_checkout: "Till kassan", count_in_cart: "{{count}} i varukorgen",
    ada_previous_question: "Föregående fråga", back: "Tillbaka", select_variant: "Välj variant",
    x_of_y: "{{current}} av {{total}}", picked_count: "{{count}} av {{max}} valda", skip_question: "Hoppa över frågan",
    analyzing_title: "Vi letar fram din perfekta match", analyzing_body: "Vi jämför dina svar med varje doft i vårt sortiment.",
    analyzing_done_title: "Vi har hittat din perfekta match", analyzing_done_body: "Din match och en garderob med 6 dofter är klara, med ett erbjudande reserverat åt dig.",
    analyzing_cta: "Visa min match", match_eyebrow: "Din perfekta match", best_match: "Bästa match", match_pct: "{{percent}}% match",
    offer_label: "Din doftgarderob", offer_value: "{{count}} × 50 ml flaskor utvalda åt dig", you_save: "Du sparar {{amount}}",
    perk_shipping: "Fri frakt", perk_guarantee: "60 dagars pengarna tillbaka", perk_guarantee_note: "garanti", perk_gift: "Gratis mysteriegåva", perk_gift_note: "i din beställning",
    reserved_for: "Reserverad i", checkout_now: "Gå till kassan nu",
    timer_note: "Ditt set är reserverat medan tiden räknas ned.", timer_note_gift: "Ditt set och din gratis mysteriegåva är reserverade medan tiden räknas ned.",
    timer_done: "Gå till kassan nu för att säkra ditt set.", timer_done_gift: "Gå till kassan nu för att säkra ditt set och din gratis mysteriegåva.",
    pack_title: "Dina {{count}} dofter", pack_title_signature: "Ditt signaturset", pack_sub: "Tryck på Byt på valfri flaska för att välja en annan doft.",
    swap: "Byt", picker_title: "Byt ut {{title}}", picker_sub: "Välj en annan doft till ditt set.", picker_search: "Sök doft eller parfym",
    picker_matches: "Dina matchningar", picker_empty: "Inga dofter hittades.", in_set: "{{title}} ligger nu i ditt set", close: "Stäng" },
  da: { next: "Næste", x_complete: "{{percent}}% færdig", add_to_cart: "Læg i kurv", sold_out: "Udsolgt", retake_quiz: "Tag quizzen igen",
    proceed_to_cart: "Gå til kurven", bundle_cta: "Få alle {{count}} i pakken", proceed_to_checkout: "Gå til kassen", count_in_cart: "{{count}} i kurven",
    ada_previous_question: "Forrige spørgsmål", back: "Tilbage", select_variant: "Vælg variant",
    x_of_y: "{{current}} af {{total}}", picked_count: "{{count}} af {{max}} valgt", skip_question: "Spring spørgsmålet over",
    analyzing_title: "Vi finder dit perfekte match", analyzing_body: "Vi sammenligner dine svar med hver eneste duft i vores sortiment.",
    analyzing_done_title: "Vi har fundet dit perfekte match", analyzing_done_body: "Dit match og en garderobe med 6 dufte er klar, med et tilbud reserveret til dig.",
    analyzing_cta: "Vis mit match", match_eyebrow: "Dit perfekte match", best_match: "Bedste match", match_pct: "{{percent}}% match",
    offer_label: "Din duftgarderobe", offer_value: "{{count}} × 50 ml flasker udvalgt til dig", you_save: "Du sparer {{amount}}",
    perk_shipping: "Fri fragt", perk_guarantee: "60 dages pengene tilbage", perk_guarantee_note: "garanti", perk_gift: "Gratis mysteriegave", perk_gift_note: "i din ordre",
    reserved_for: "Reserveret i", checkout_now: "Gå til kassen nu",
    timer_note: "Dit sæt er reserveret, mens tiden tæller ned.", timer_note_gift: "Dit sæt og din gratis mysteriegave er reserveret, mens tiden tæller ned.",
    timer_done: "Gå til kassen nu for at sikre dit sæt.", timer_done_gift: "Gå til kassen nu for at sikre dit sæt og din gratis mysteriegave.",
    pack_title: "Dine {{count}} dufte", pack_title_signature: "Dit signatursæt", pack_sub: "Tryk på Skift på en flaske for at vælge en anden duft.",
    swap: "Skift", picker_title: "Skift {{title}} ud", picker_sub: "Vælg en anden duft til dit sæt.", picker_search: "Søg efter duft eller parfume",
    picker_matches: "Dine matches", picker_empty: "Ingen dufte fundet.", in_set: "{{title}} er nu i dit sæt", close: "Luk" },
  fi: { next: "Seuraava", x_complete: "{{percent}}% valmis", add_to_cart: "Lisää ostoskoriin", sold_out: "Loppuunmyyty", retake_quiz: "Tee testi uudelleen",
    proceed_to_cart: "Jatka ostoskoriin", bundle_cta: "Kaikki {{count}} pakettiin", proceed_to_checkout: "Jatka kassalle", count_in_cart: "{{count}} korissa",
    ada_previous_question: "Edellinen kysymys", back: "Takaisin", select_variant: "Valitse vaihtoehto",
    x_of_y: "{{current}} / {{total}}", picked_count: "{{count}}/{{max}} valittu", skip_question: "Ohita kysymys",
    analyzing_title: "Etsimme täydellistä tuoksuasi", analyzing_body: "Vertaamme vastauksiasi jokaiseen valikoimamme tuoksuun.",
    analyzing_done_title: "Löysimme täydellisen tuoksusi", analyzing_done_body: "Tuoksusi ja kuuden tuoksun valikoima ovat valmiina, ja sinulle on varattu tarjous.",
    analyzing_cta: "Näytä tuoksuni", match_eyebrow: "Täydellinen tuoksusi", best_match: "Paras osuma", match_pct: "{{percent}}% osuma",
    offer_label: "Tuoksuvalikoimasi", offer_value: "{{count}} × 50 ml pulloa valittu sinulle", you_save: "Säästät {{amount}}",
    perk_shipping: "Ilmainen toimitus", perk_guarantee: "60 päivän rahat takaisin", perk_guarantee_note: "-takuu", perk_gift: "Ilmainen yllätyslahja", perk_gift_note: "tilauksesi mukana",
    reserved_for: "Varattu vielä", checkout_now: "Siirry kassalle nyt",
    timer_note: "Settisi on varattu, kunnes aika loppuu.", timer_note_gift: "Settisi ja ilmainen yllätyslahjasi on varattu, kunnes aika loppuu.",
    timer_done: "Siirry kassalle nyt ja varmista settisi.", timer_done_gift: "Siirry kassalle nyt ja varmista settisi ja ilmainen yllätyslahjasi.",
    pack_title: "Sinun {{count}} tuoksuasi", pack_title_signature: "Tunnustuoksusettisi", pack_sub: "Napauta Vaihda missä tahansa pullossa valitaksesi toisen tuoksun.",
    swap: "Vaihda", picker_title: "Vaihda {{title}}", picker_sub: "Valitse settiisi toinen tuoksu.", picker_search: "Hae tuoksua tai hajuvettä",
    picker_matches: "Sinun osumasi", picker_empty: "Tuoksuja ei löytynyt.", in_set: "{{title}} lisättiin settiisi", close: "Sulje" },
};
const LANGS = { sv: { col: 1, name: "Hitta din doft (Sverige)", profile: "Doftprofil" }, da: { col: 2, name: "Find din duft (Danmark)", profile: "Duftprofil" }, fi: { col: 3, name: "Löydä tuoksusi (Suomi)", profile: "Tuoksuprofiili" } };

const KEYS = new Set(["name", "content", "label", "imageAltText", "errorMessage", "heading", "description", "body"]);
const un = (s) => s.replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

function translator(lang) {
  const { col, profile } = LANGS[lang];
  const dict = new Map(ROWS.map((r) => [r[0], r[col]]));
  for (const s of SAME) dict.set(s, s);
  for (const p of PROFILES) dict.set(`Scent profile: ${p}`, `${profile}: ${p}`);
  const missing = new Set();
  const line = (s) => (dict.has(s) ? dict.get(s) : (missing.add(s), s));
  const value = (v) => {
    const ps = v.match(/<p>(.*?)<\/p>/g);
    return ps ? ps.map((p) => `<p>${esc(line(un(p.slice(3, -4))))}</p>`).join("") : line(un(v));
  };
  const walk = (o) => {
    if (Array.isArray(o)) return o.map(walk);
    if (!o || typeof o !== "object") return o;
    const out = {};
    for (const k in o) out[k] = typeof o[k] === "string" && KEYS.has(k) && o[k].trim() ? value(o[k]) : walk(o[k]);
    return out;
  };
  return { walk, missing };
}

// quiz.scents (note names) and the "why" phrases on choices / scents: own tables, one form per template slot.
const SC = require("./magyx-scent-quiz.scents.i18n.cjs");
function scentsTranslator(col, missing) {
  const why = new Map(SC.WHY.map((r) => [r[0], r[col]])), notes = new Map(SC.NOTES.map((r) => [r[0], r[col]]));
  const t = (m) => (s) => (!s ? s : m.has(s) ? m.get(s) : (missing.add(s), s));
  return (def) => {
    for (const q of def.questions) for (const b of q.blocks) for (const c of b.preferences?.choices || [])
      if (c.why) c.why = Object.fromEntries(Object.entries(c.why).map(([k, v]) => [k, t(why)(v)]));
    for (const s of def.scents || []) {
      s.notes = Object.fromEntries(Object.entries(s.notes).map(([k, ns]) => [k, ns.map(t(notes))]));
      s.vibe = t(why)(s.vibe);
      s.occ = t(why)(s.occ);
    }
    return def;
  };
}

const src = JSON.parse(fs.readFileSync(path.join(__dirname, "magyx-scent-quiz.json"), "utf8"));
let bad = 0;
for (const lang of Object.keys(LANGS)) {
  const { walk, missing } = translator(lang);
  // scents carry designer perfume names (proper names): kept out of the generic walk, their notes go through the table.
  const def = scentsTranslator(LANGS[lang].col, missing)({ ...walk({ ...src, name: "", scents: [] }), scents: JSON.parse(JSON.stringify(src.scents || [])) });
  def.name = LANGS[lang].name;
  def.content = Object.fromEntries(Object.entries({ ...UI[lang], ...SC.UI[lang] }).map(([k, value]) => [k, { value, category: "general" }]));
  if (missing.size) { bad++; console.error(`${lang}: no translation for`, [...missing]); continue; }
  fs.writeFileSync(path.join(__dirname, `magyx-scent-quiz.${lang}.json`), JSON.stringify(def, null, 1) + "\n");
  console.log(`${lang}: wrote dev/magyx-scent-quiz.${lang}.json`);
}
if (bad) process.exit(1);
