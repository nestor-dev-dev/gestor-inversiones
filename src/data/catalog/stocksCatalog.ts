import type { CatalogProduct, PlatformRegion } from '../../domain/models/asset';

type StockTuple = readonly [
  id: string,
  name: string,
  officialName: string,
  ticker: string,
  exchange: string,
  shortDescription: string,
  tags: readonly string[],
  isin?: string,
  defaultPlatform?: string,
  notes?: string,
];

function buildStockProduct([
  id,
  name,
  officialName,
  ticker,
  exchange,
  shortDescription,
  tags,
  isin,
  defaultPlatform = 'Trade Republic',
  notes,
]: StockTuple): CatalogProduct {
  const defaultRegion: PlatformRegion =
    defaultPlatform === 'Mercado Privado / Pre-IPO' ? 'non_eu' : 'es';

  return {
    id: `stock-${id}`,
    category: 'stocks',
    name,
    shortDescription,
    tags,
    variants: [
      {
        id: `${id}-stock`,
        provider: exchange,
        officialName,
        ...(isin ? { isin } : {}),
        ticker,
        ter: 0,
        taxTreatment: 'no_traspasable',
        defaultPlatform,
        defaultRegion,
        ...(notes ? { notes } : {}),
      },
    ],
  };
}

const STOCK_SEEDS: readonly StockTuple[] = [
  // =========================================================================
  // 1. EE.UU. · MEGACAPS, TECNOLOGÍA, IA Y SEMICONDUCTORES (40)
  // =========================================================================
  ['nvda', 'NVIDIA Corp. (NVDA)', 'NVIDIA Corporation', 'NVDA', 'NASDAQ (EE.UU.)', 'GPUs, centros de datos e infraestructura de inteligencia artificial.', ['nvidia', 'nvda', 'ia', 'semiconductores', 'chips'], 'US67066G1040'],
  ['aapl', 'Apple Inc. (AAPL)', 'Apple Inc.', 'AAPL', 'NASDAQ (EE.UU.)', 'Hardware, servicios y ecosistema tecnológico global.', ['apple', 'aapl', 'tech', 'usa', 'iphone'], 'US0378331005'],
  ['msft', 'Microsoft Corp. (MSFT)', 'Microsoft Corporation', 'MSFT', 'NASDAQ (EE.UU.)', 'Software empresarial, nube Azure e inteligencia artificial.', ['microsoft', 'msft', 'cloud', 'ia', 'azure'], 'US5949181045'],
  ['amzn', 'Amazon.com Inc. (AMZN)', 'Amazon.com, Inc.', 'AMZN', 'NASDAQ (EE.UU.)', 'Comercio electrónico global, logística y AWS Cloud.', ['amazon', 'amzn', 'aws', 'cloud', 'ecommerce'], 'US0231351067'],
  ['googl', 'Alphabet Inc. (GOOGL)', 'Alphabet Inc. Class A', 'GOOGL', 'NASDAQ (EE.UU.)', 'Google Search, YouTube, Google Cloud y DeepMind.', ['google', 'alphabet', 'googl', 'ia', 'youtube'], 'US02079K3059'],
  ['meta', 'Meta Platforms (META)', 'Meta Platforms, Inc.', 'META', 'NASDAQ (EE.UU.)', 'Redes sociales, publicidad digital e inteligencia artificial.', ['meta', 'facebook', 'instagram', 'whatsapp', 'ia'], 'US30303M1027'],
  ['avgo', 'Broadcom Inc. (AVGO)', 'Broadcom Inc.', 'AVGO', 'NASDAQ (EE.UU.)', 'Semiconductores de red, ASICs de IA y software de infraestructura.', ['broadcom', 'avgo', 'semiconductores', 'ia'], 'US11135F1012'],
  ['tsla', 'Tesla Inc. (TSLA)', 'Tesla, Inc.', 'TSLA', 'NASDAQ (EE.UU.)', 'Vehículos eléctricos, almacenamiento energético y robótica.', ['tesla', 'tsla', 'ev', 'robotica', 'musk'], 'US88160R1014'],
  ['spcx', 'SpaceX (SPCX)', 'Space Exploration Technologies Corp.', 'SPCX', 'NASDAQ (EE.UU.)', 'Lanzadores reutilizables, Starlink e infraestructura aeroespacial e IA.', ['spacex', 'spcx', 'starlink', 'espacio', 'cohetes', 'musk', 'ia'], 'US84615Q1031'],
  ['ant', 'Anthropic (ANT)', 'Anthropic, PBC', 'ANT', 'NASDAQ (EE.UU.)', 'Laboratorio de inteligencia artificial de frontera creador de Claude.', ['anthropic', 'ant', 'claude', 'ia', 'llm', 'ai'], 'US03703U1079'],
  ['tsm', 'TSMC (TSM)', 'Taiwan Semiconductor Manufacturing Co.', 'TSM', 'NYSE ADR', 'Mayor fabricante mundial de semiconductores avanzados.', ['tsmc', 'chips', 'semiconductores', 'taiwan'], 'US8740391003'],
  ['amd', 'Advanced Micro Devices (AMD)', 'Advanced Micro Devices, Inc.', 'AMD', 'NASDAQ (EE.UU.)', 'Procesadores Ryzen/EPYC y aceleradores GPU para centros de datos.', ['amd', 'cpus', 'semiconductores', 'gpu'], 'US0079031078'],
  ['nflx', 'Netflix Inc. (NFLX)', 'Netflix, Inc.', 'NFLX', 'NASDAQ (EE.UU.)', 'Plataforma global de streaming y producción audiovisual.', ['netflix', 'nflx', 'streaming', 'entretenimiento'], 'US64110L1061'],
  ['pltr', 'Palantir Technologies (PLTR)', 'Palantir Technologies Inc.', 'PLTR', 'NASDAQ (EE.UU.)', 'Software de análisis de datos e IA para gobiernos y empresas.', ['palantir', 'pltr', 'ia', 'software', 'defensa'], 'US69608A1088'],
  ['orcl', 'Oracle Corp. (ORCL)', 'Oracle Corporation', 'ORCL', 'NYSE (EE.UU.)', 'Bases de datos empresariales e infraestructura cloud OCI.', ['oracle', 'orcl', 'cloud', 'software', 'ia'], 'US68389X1054'],
  ['crm', 'Salesforce Inc. (CRM)', 'Salesforce, Inc.', 'CRM', 'NYSE (EE.UU.)', 'Líder mundial en CRM en la nube y agentes empresariales de IA.', ['salesforce', 'crm', 'saas', 'cloud']],
  ['adbe', 'Adobe Inc. (ADBE)', 'Adobe Inc.', 'ADBE', 'NASDAQ (EE.UU.)', 'Software creativo, documentos digitales y marketing cloud.', ['adobe', 'adbe', 'software', 'saas', 'creatividad']],
  ['now', 'ServiceNow Inc. (NOW)', 'ServiceNow, Inc.', 'NOW', 'NYSE (EE.UU.)', 'Automatización de flujos de trabajo TI y software empresarial.', ['servicenow', 'now', 'saas', 'software']],
  ['intc', 'Intel Corp. (INTC)', 'Intel Corporation', 'INTC', 'NASDAQ (EE.UU.)', 'Diseño y fabricación de microprocesadores y fundición de chips.', ['intel', 'intc', 'semiconductores', 'chips']],
  ['qcom', 'Qualcomm Inc. (QCOM)', 'QUALCOMM Incorporated', 'QCOM', 'NASDAQ (EE.UU.)', 'Chips Snapdragon para móviles, automoción e IA en el borde.', ['qualcomm', 'qcom', 'semiconductores', '5g']],
  ['txn', 'Texas Instruments (TXN)', 'Texas Instruments Incorporated', 'TXN', 'NASDAQ (EE.UU.)', 'Semiconductores analógicos e integrados con dividendo creciente.', ['texas instruments', 'txn', 'semiconductores', 'dividendos']],
  ['mu', 'Micron Technology (MU)', 'Micron Technology, Inc.', 'MU', 'NASDAQ (EE.UU.)', 'Memorias HBM, DRAM y NAND esenciales para servidores de IA.', ['micron', 'mu', 'memoria', 'hbm', 'semiconductores']],
  ['arm', 'Arm Holdings (ARM)', 'Arm Holdings plc', 'ARM', 'NASDAQ (EE.UU.)', 'Arquitectura de procesadores dominante en móviles y centros de datos.', ['arm', 'chips', 'semiconductores', 'ia']],
  ['amat', 'Applied Materials (AMAT)', 'Applied Materials, Inc.', 'AMAT', 'NASDAQ (EE.UU.)', 'Maquinaria esencial para la fabricación de semiconductores.', ['applied materials', 'amat', 'semiconductores']],
  ['lrcx', 'Lam Research (LRCX)', 'Lam Research Corporation', 'LRCX', 'NASDAQ (EE.UU.)', 'Equipos de grabado y deposición para obleas de semiconductores.', ['lam research', 'lrcx', 'semiconductores']],
  ['klac', 'KLA Corporation (KLAC)', 'KLA Corporation', 'KLAC', 'NASDAQ (EE.UU.)', 'Control de procesos e inspección óptica para fábricas de chips.', ['kla', 'klac', 'semiconductores']],
  ['mrvl', 'Marvell Technology (MRVL)', 'Marvell Technology, Inc.', 'MRVL', 'NASDAQ (EE.UU.)', 'Semiconductores para conectividad óptica, centros de datos y ASICs.', ['marvell', 'mrvl', 'semiconductores', 'ia']],
  ['anet', 'Arista Networks (ANET)', 'Arista Networks, Inc.', 'ANET', 'NYSE (EE.UU.)', 'Switches y redes de altísima velocidad para clusters de IA y cloud.', ['arista', 'anet', 'redes', 'cloud', 'ia']],
  ['smci', 'Super Micro Computer (SMCI)', 'Super Micro Computer, Inc.', 'SMCI', 'NASDAQ (EE.UU.)', 'Servidores de alto rendimiento y refrigeración líquida para IA.', ['supermicro', 'smci', 'servidores', 'ia']],
  ['csco', 'Cisco Systems (CSCO)', 'Cisco Systems, Inc.', 'CSCO', 'NASDAQ (EE.UU.)', 'Infraestructura de redes, ciberseguridad y telecomunicaciones.', ['cisco', 'csco', 'redes', 'dividendos']],
  ['ibm', 'IBM (IBM)', 'International Business Machines Corp.', 'IBM', 'NYSE (EE.UU.)', 'Nube híbrida, consultoría empresarial, IA y computación cuántica.', ['ibm', 'cloud', 'cuantica', 'dividendos']],
  ['acn', 'Accenture plc (ACN)', 'Accenture plc', 'ACN', 'NYSE (EE.UU.)', 'Consultoría tecnológica, transformación digital e integración de IA.', ['accenture', 'acn', 'consultoria', 'tech']],
  ['intu', 'Intuit Inc. (INTU)', 'Intuit Inc.', 'INTU', 'NASDAQ (EE.UU.)', 'Software fiscal y financiero (TurboTax, QuickBooks, Credit Karma).', ['intuit', 'intu', 'saas', 'fintech']],
  ['panw', 'Palo Alto Networks (PANW)', 'Palo Alto Networks, Inc.', 'PANW', 'NASDAQ (EE.UU.)', 'Líder global en ciberseguridad corporativa y firewalls en nube.', ['palo alto', 'panw', 'ciberseguridad']],
  ['crwd', 'CrowdStrike Holdings (CRWD)', 'CrowdStrike Holdings, Inc.', 'CRWD', 'NASDAQ (EE.UU.)', 'Ciberseguridad cloud-native para endpoints basada en IA.', ['crowdstrike', 'crwd', 'ciberseguridad']],
  ['ftnt', 'Fortinet Inc. (FTNT)', 'Fortinet, Inc.', 'FTNT', 'NASDAQ (EE.UU.)', 'Soluciones integradas de ciberseguridad y redes empresariales.', ['fortinet', 'ftnt', 'ciberseguridad']],
  ['net', 'Cloudflare Inc. (NET)', 'Cloudflare, Inc.', 'NET', 'NYSE (EE.UU.)', 'Red global edge, CDN, protección DDoS y cómputo serverless.', ['cloudflare', 'net', 'cloud', 'ciberseguridad']],
  ['snow', 'Snowflake Inc. (SNOW)', 'Snowflake Inc.', 'SNOW', 'NYSE (EE.UU.)', 'Plataforma de datos y analítica cloud para empresas.', ['snowflake', 'snow', 'datos', 'cloud']],
  ['ddog', 'Datadog Inc. (DDOG)', 'Datadog, Inc.', 'DDOG', 'NASDAQ (EE.UU.)', 'Monitorización, observabilidad y seguridad de aplicaciones cloud.', ['datadog', 'ddog', 'cloud', 'saas']],
  ['shop', 'Shopify Inc. (SHOP)', 'Shopify Inc.', 'SHOP', 'NYSE / TSX', 'Infraestructura de comercio electrónico para millones de comercios.', ['shopify', 'shop', 'ecommerce', 'saas']],

  // =========================================================================
  // 2. NUEVAS COTIZADAS, IA, ESPACIO, CUÁNTICA, FINTECH Y NICHO (26)
  // =========================================================================
  ['rddt', 'Reddit Inc. (RDDT)', 'Reddit, Inc.', 'RDDT', 'NYSE (EE.UU.)', 'Red social de comunidades, publicidad digital y licencias de datos para IA.', ['reddit', 'rddt', 'redes sociales', 'ia', 'nicho'], 'US75734B1008'],
  ['fig', 'Figma Inc. (FIG)', 'Figma, Inc.', 'FIG', 'NYSE (EE.UU.)', 'Plataforma colaborativa líder de diseño de interfaces y producto digital.', ['figma', 'fig', 'diseno', 'saas', 'ui', 'ux'], 'US3168411052'],
  ['crwv', 'CoreWeave Inc. (CRWV)', 'CoreWeave, Inc.', 'CRWV', 'NASDAQ (EE.UU.)', 'Nube especializada en infraestructura GPU a gran escala para IA.', ['coreweave', 'crwv', 'ia', 'gpu', 'cloud', 'neocloud']],
  ['klar', 'Klarna Group (KLAR)', 'Klarna Group plc', 'KLAR', 'NYSE (EE.UU.)', 'Fintech europea de pagos flexibles (BNPL) y compras con IA.', ['klarna', 'klar', 'fintech', 'pagos', 'bnpl']],
  ['crcl', 'Circle Internet Group (CRCL)', 'Circle Internet Group, Inc.', 'CRCL', 'NYSE (EE.UU.)', 'Emisor regulado de las stablecoins USDC y EURC e infraestructura blockchain.', ['circle', 'crcl', 'usdc', 'stablecoin', 'cripto', 'fintech'], 'US1725731079'],
  ['chym', 'Chime Financial (CHYM)', 'Chime Financial, Inc.', 'CHYM', 'NASDAQ (EE.UU.)', 'Neobanco digital líder en Estados Unidos sin comisiones bancarias.', ['chime', 'chym', 'neobanco', 'fintech']],
  ['app', 'AppLovin Corp. (APP)', 'AppLovin Corporation', 'APP', 'NASDAQ (EE.UU.)', 'Motor de publicidad móvil y monetización impulsado por IA (AXON).', ['applovin', 'app', 'ia', 'publicidad', 'gaming']],
  ['rklb', 'Rocket Lab (RKLB)', 'Rocket Lab Corporation', 'RKLB', 'NASDAQ (EE.UU.)', 'Cohetes Electron/Neutron y sistemas espaciales end-to-end.', ['rocket lab', 'rklb', 'espacio', 'cohetes', 'aeroespacial']],
  ['asts', 'AST SpaceMobile (ASTS)', 'AST SpaceMobile, Inc.', 'ASTS', 'NASDAQ (EE.UU.)', 'Red celular satelital directa a smartphones convencionales.', ['ast spacemobile', 'asts', 'satelites', 'espacio', 'telecom']],
  ['lunr', 'Intuitive Machines (LUNR)', 'Intuitive Machines, Inc.', 'LUNR', 'NASDAQ (EE.UU.)', 'Misiones lunares, aterrizadores y comunicaciones espaciales.', ['intuitive machines', 'lunr', 'espacio', 'luna']],
  ['ionq', 'IonQ Inc. (IONQ)', 'IonQ, Inc.', 'IONQ', 'NYSE (EE.UU.)', 'Computación cuántica comercial basada en iones atrapados.', ['ionq', 'cuantica', 'quantum', 'deep tech']],
  ['rgti', 'Rigetti Computing (RGTI)', 'Rigetti Computing, Inc.', 'RGTI', 'NASDAQ (EE.UU.)', 'Procesadores cuánticos superconductores y nube cuántica.', ['rigetti', 'rgti', 'cuantica', 'quantum']],
  ['oklo', 'Oklo Inc. (OKLO)', 'Oklo Inc.', 'OKLO', 'NYSE (EE.UU.)', 'Microrreactores nucleares avanzados orientados a centros de datos de IA.', ['oklo', 'nuclear', 'energia', 'ia', 'smr']],
  ['smr', 'NuScale Power (SMR)', 'NuScale Power Corporation', 'SMR', 'NYSE (EE.UU.)', 'Reactores nucleares modulares pequeños (SMR) de energía limpia.', ['nuscale', 'smr', 'nuclear', 'energia']],
  ['ceg', 'Constellation Energy (CEG)', 'Constellation Energy Corporation', 'CEG', 'NASDAQ (EE.UU.)', 'Mayor productor de energía nuclear limpia de EE.UU. para centros de datos.', ['constellation', 'ceg', 'nuclear', 'energia', 'ia']],
  ['vst', 'Vistra Corp. (VST)', 'Vistra Corp.', 'VST', 'NYSE (EE.UU.)', 'Generación eléctrica nuclear, gas y almacenamiento energético.', ['vistra', 'vst', 'energia', 'ia', 'electricas']],
  ['mstr', 'Strategy / MicroStrategy (MSTR)', 'Strategy Inc. (MicroStrategy)', 'MSTR', 'NASDAQ (EE.UU.)', 'Software analítico y mayor tesorería corporativa de Bitcoin en bolsa.', ['microstrategy', 'strategy', 'mstr', 'bitcoin', 'btc', 'cripto']],
  ['duol', 'Duolingo Inc. (DUOL)', 'Duolingo, Inc.', 'DUOL', 'NASDAQ (EE.UU.)', 'App líder mundial de aprendizaje gamificado de idiomas con IA.', ['duolingo', 'duol', 'educacion', 'ia', 'app']],
  ['rblx', 'Roblox Corp. (RBLX)', 'Roblox Corporation', 'RBLX', 'NYSE (EE.UU.)', 'Plataforma global de videojuegos sociales y creación 3D.', ['roblox', 'rblx', 'gaming', 'videojuegos']],
  ['hims', 'Hims & Hers Health (HIMS)', 'Hims & Hers Health, Inc.', 'HIMS', 'NYSE (EE.UU.)', 'Telemedicina y salud personalizada directa al consumidor.', ['hims', 'hers', 'telemedicina', 'salud']],
  ['axon', 'Axon Enterprise (AXON)', 'Axon Enterprise, Inc.', 'AXON', 'NASDAQ (EE.UU.)', 'Tecnología de seguridad pública, cámaras corporales, Taser y nube.', ['axon', 'seguridad', 'defensa', 'saas']],
  ['nbis', 'Nebius Group (NBIS)', 'Nebius Group N.V.', 'NBIS', 'NASDAQ (EE.UU.)', 'Infraestructura cloud de IA en Europa y EE.UU. y conducción autónoma.', ['nebius', 'nbis', 'ia', 'cloud', 'gpu']],
  ['tem', 'Tempus AI (TEM)', 'Tempus AI, Inc.', 'TEM', 'NASDAQ (EE.UU.)', 'Medicina de precisión y diagnóstico clínico impulsado por IA.', ['tempus', 'tem', 'ia', 'salud', 'biotech']],
  ['rivn', 'Rivian Automotive (RIVN)', 'Rivian Automotive, Inc.', 'RIVN', 'NASDAQ (EE.UU.)', 'Fabricante estadounidense de SUVs, pickups y furgonetas eléctricas.', ['rivian', 'rivn', 'ev', 'coches electricos']],
  ['stripe', 'Stripe (Pre-IPO / Privada)', 'Stripe, Inc. (Participación Privada)', 'STRIPE', 'Mercado Privado / Pre-IPO', 'Infraestructura global de pagos online (empresa aún privada).', ['stripe', 'pagos', 'fintech', 'pre-ipo', 'privada'], undefined, 'Mercado Privado / Pre-IPO', 'Empresa no cotizada: útil para registrar participaciones en mercado secundario o equity.'],
  ['openai', 'OpenAI (Pre-IPO / Privada)', 'OpenAI, Inc. (Participación Privada)', 'OPENAI', 'Mercado Privado / Pre-IPO', 'Creador de ChatGPT y modelos frontera de IA (empresa aún privada).', ['openai', 'chatgpt', 'ia', 'pre-ipo', 'privada'], undefined, 'Mercado Privado / Pre-IPO', 'Empresa no cotizada: útil para registrar participaciones en mercado secundario o fondos.'],

  // =========================================================================
  // 3. EE.UU. · FINANZAS, PAGOS Y FINTECH (20)
  // =========================================================================
  ['brkb', 'Berkshire Hathaway Class B (BRK.B)', 'Berkshire Hathaway Inc. Class B', 'BRK.B', 'NYSE (EE.UU.)', 'Conglomerado diversificado de seguros, ferrocarriles, energía e inversiones.', ['berkshire', 'buffett', 'brk', 'value'], 'US0846707026'],
  ['jpm', 'JPMorgan Chase & Co. (JPM)', 'JPMorgan Chase & Co.', 'JPM', 'NYSE (EE.UU.)', 'Mayor banco estadounidense por activos y banca de inversión global.', ['jpmorgan', 'jpm', 'banca', 'usa'], 'US46625H1005'],
  ['v', 'Visa Inc. (V)', 'Visa Inc.', 'V', 'NYSE (EE.UU.)', 'Red global de pagos electrónicos con altos márgenes.', ['visa', 'pagos', 'tarjetas'], 'US92826C8394'],
  ['ma', 'Mastercard Inc. (MA)', 'Mastercard Incorporated', 'MA', 'NYSE (EE.UU.)', 'Red internacional de pagos y servicios financieros digitales.', ['mastercard', 'ma', 'pagos', 'tarjetas'], 'US57636Q1040'],
  ['bac', 'Bank of America (BAC)', 'Bank of America Corporation', 'BAC', 'NYSE (EE.UU.)', 'Banca comercial, consumo y gestión patrimonial en EE.UU.', ['bank of america', 'bac', 'banca']],
  ['wfc', 'Wells Fargo (WFC)', 'Wells Fargo & Company', 'WFC', 'NYSE (EE.UU.)', 'Gran banco minorista e hipotecario de Estados Unidos.', ['wells fargo', 'wfc', 'banca']],
  ['gs', 'Goldman Sachs (GS)', 'The Goldman Sachs Group, Inc.', 'GS', 'NYSE (EE.UU.)', 'Banca de inversión institucional, mercados y gestión de activos.', ['goldman sachs', 'gs', 'banca']],
  ['ms', 'Morgan Stanley (MS)', 'Morgan Stanley', 'MS', 'NYSE (EE.UU.)', 'Gestión de patrimonios, banca de inversión y asesoramiento global.', ['morgan stanley', 'ms', 'banca']],
  ['c', 'Citigroup Inc. (C)', 'Citigroup Inc.', 'C', 'NYSE (EE.UU.)', 'Banca corporativa internacional y servicios financieros.', ['citigroup', 'citi', 'banca']],
  ['axp', 'American Express (AXP)', 'American Express Company', 'AXP', 'NYSE (EE.UU.)', 'Red cerrada de tarjetas premium, viajes y pagos corporativos.', ['american express', 'amex', 'axp', 'pagos']],
  ['blk', 'BlackRock Inc. (BLK)', 'BlackRock, Inc.', 'BLK', 'NYSE (EE.UU.)', 'Mayor gestora de activos del mundo (iShares, Aladdin).', ['blackrock', 'blk', 'ishares', 'gestora']],
  ['schw', 'Charles Schwab (SCHW)', 'The Charles Schwab Corporation', 'SCHW', 'NYSE (EE.UU.)', 'Bróker minorista y custodio líder en Estados Unidos.', ['schwab', 'schw', 'broker', 'finanzas']],
  ['spgi', 'S&P Global Inc. (SPGI)', 'S&P Global Inc.', 'SPGI', 'NYSE (EE.UU.)', 'Índices bursátiles (S&P 500), ratings crediticios y datos financieros.', ['sp global', 'spgi', 'indices', 'ratings']],
  ['mco', 'Moody’s Corp. (MCO)', 'Moody’s Corporation', 'MCO', 'NYSE (EE.UU.)', 'Agencia líder de calificación crediticia y análisis de riesgos.', ['moodys', 'mco', 'ratings', 'finanzas']],
  ['pypl', 'PayPal Holdings (PYPL)', 'PayPal Holdings, Inc.', 'PYPL', 'NASDAQ (EE.UU.)', 'Pagos digitales globales, Braintree y Venmo.', ['paypal', 'pypl', 'fintech', 'pagos']],
  ['xyz', 'Block Inc. (XYZ)', 'Block, Inc. (antes Square)', 'XYZ', 'NYSE (EE.UU.)', 'Ecosistema fintech con Square, Cash App y servicios Bitcoin.', ['block', 'square', 'xyz', 'sq', 'fintech', 'bitcoin']],
  ['coin', 'Coinbase Global (COIN)', 'Coinbase Global, Inc.', 'COIN', 'NASDAQ (EE.UU.)', 'Mayor exchange cotizado de criptomonedas y custodio institucional.', ['coinbase', 'coin', 'cripto', 'bitcoin']],
  ['hood', 'Robinhood Markets (HOOD)', 'Robinhood Markets, Inc.', 'HOOD', 'NASDAQ (EE.UU.)', 'Plataforma de inversión minorista sin comisiones y cripto.', ['robinhood', 'hood', 'broker', 'fintech']],
  ['sofi', 'SoFi Technologies (SOFI)', 'SoFi Technologies, Inc.', 'SOFI', 'NASDAQ (EE.UU.)', 'Banca digital todo-en-uno, préstamos e inversión en EE.UU.', ['sofi', 'fintech', 'neobanco']],
  ['nu', 'Nu Holdings / Nubank (NU)', 'Nu Holdings Ltd.', 'NU', 'NYSE (EE.UU.)', 'Mayor banco digital de Latinoamérica (Brasil, México, Colombia).', ['nubank', 'nu', 'fintech', 'latam']],

  // =========================================================================
  // 4. EE.UU. · SALUD, FARMA Y BIOTECNOLOGÍA (15)
  // =========================================================================
  ['lly', 'Eli Lilly and Company (LLY)', 'Eli Lilly and Company', 'LLY', 'NYSE (EE.UU.)', 'Farmacéutica estadounidense líder en salud metabólica y oncología.', ['eli lilly', 'lly', 'salud', 'farma'], 'US5324571083'],
  ['unh', 'UnitedHealth Group (UNH)', 'UnitedHealth Group Incorporated', 'UNH', 'NYSE (EE.UU.)', 'Mayor aseguradora de salud y servicios clínicos (Optum) de EE.UU.', ['unitedhealth', 'unh', 'salud', 'seguros']],
  ['jnj', 'Johnson & Johnson (JNJ)', 'Johnson & Johnson', 'JNJ', 'NYSE (EE.UU.)', 'Farmacéutica y dispositivos médicos (Dividend King histórico).', ['johnson', 'jnj', 'salud', 'dividendos']],
  ['abbv', 'AbbVie Inc. (ABBV)', 'AbbVie Inc.', 'ABBV', 'NYSE (EE.UU.)', 'Biofarmacéutica especializada en inmunología, oncología y estética.', ['abbvie', 'abbv', 'farma', 'dividendos']],
  ['mrk', 'Merck & Co. (MRK)', 'Merck & Co., Inc.', 'MRK', 'NYSE (EE.UU.)', 'Gigante farmacéutico (Keytruda, vacunas y salud animal).', ['merck', 'mrk', 'farma', 'salud']],
  ['pfe', 'Pfizer Inc. (PFE)', 'Pfizer Inc.', 'PFE', 'NYSE (EE.UU.)', 'Multinacional farmacéutica en oncología, vacunas y medicamentos.', ['pfizer', 'pfe', 'farma', 'dividendos']],
  ['tmo', 'Thermo Fisher Scientific (TMO)', 'Thermo Fisher Scientific Inc.', 'TMO', 'NYSE (EE.UU.)', 'Equipamiento científico, diagnóstico y reactivos para laboratorios.', ['thermo fisher', 'tmo', 'salud', 'laboratorio']],
  ['abt', 'Abbott Laboratories (ABT)', 'Abbott Laboratories', 'ABT', 'NYSE (EE.UU.)', 'Dispositivos médicos, sensores de glucosa (FreeStyle) y nutrición.', ['abbott', 'abt', 'salud', 'dividendos']],
  ['dhr', 'Danaher Corp. (DHR)', 'Danaher Corporation', 'DHR', 'NYSE (EE.UU.)', 'Ciencias de la vida, biotecnología y diagnóstico clínico.', ['danaher', 'dhr', 'salud', 'biotech']],
  ['isrg', 'Intuitive Surgical (ISRG)', 'Intuitive Surgical, Inc.', 'ISRG', 'NASDAQ (EE.UU.)', 'Pionero en cirugía robótica asistida con el sistema Da Vinci.', ['intuitive surgical', 'isrg', 'robotica', 'salud']],
  ['amgn', 'Amgen Inc. (AMGN)', 'Amgen Inc.', 'AMGN', 'NASDAQ (EE.UU.)', 'Biotecnología consolidada con sólida generación de caja y dividendo.', ['amgen', 'amgn', 'biotech', 'dividendos']],
  ['gild', 'Gilead Sciences (GILD)', 'Gilead Sciences, Inc.', 'GILD', 'NASDAQ (EE.UU.)', 'Biofarmacéutica líder en antivirales y terapias oncológicas.', ['gilead', 'gild', 'biotech', 'salud']],
  ['vrtx', 'Vertex Pharmaceuticals (VRTX)', 'Vertex Pharmaceuticals Incorporated', 'VRTX', 'NASDAQ (EE.UU.)', 'Biotecnología enfocada en fibrosis quística y terapias génicas.', ['vertex', 'vrtx', 'biotech', 'salud']],
  ['regn', 'Regeneron Pharmaceuticals (REGN)', 'Regeneron Pharmaceuticals, Inc.', 'REGN', 'NASDAQ (EE.UU.)', 'Innovación en anticuerpos monoclonales, oftalmología e inmunología.', ['regeneron', 'regn', 'biotech', 'salud']],
  ['syk', 'Stryker Corp. (SYK)', 'Stryker Corporation', 'SYK', 'NYSE (EE.UU.)', 'Tecnología médica, ortopedia y robótica quirúrgica Mako.', ['stryker', 'syk', 'salud', 'medtech']],

  // =========================================================================
  // 5. EE.UU. · CONSUMO, RETAIL, MEDIOS Y VIAJES (20)
  // =========================================================================
  ['cost', 'Costco Wholesale (COST)', 'Costco Wholesale Corporation', 'COST', 'NASDAQ (EE.UU.)', 'Cadena global de clubes de compra por membresía.', ['costco', 'cost', 'consumo', 'retail'], 'US22160K1051'],
  ['wmt', 'Walmart Inc. (WMT)', 'Walmart Inc.', 'WMT', 'NYSE (EE.UU.)', 'Mayor minorista mundial de consumo básico y distribución.', ['walmart', 'wmt', 'consumo', 'retail'], 'US9311421039'],
  ['ko', 'The Coca-Cola Company (KO)', 'The Coca-Cola Company', 'KO', 'NYSE (EE.UU.)', 'Consumo defensivo y dividendo creciente histórico (Dividend King).', ['coca-cola', 'ko', 'dividendos', 'consumo'], 'US1912161007'],
  ['pg', 'Procter & Gamble (PG)', 'The Procter & Gamble Company', 'PG', 'NYSE (EE.UU.)', 'Multinacional líder en bienes de consumo diario y dividendo estable.', ['procter', 'pg', 'dividendos', 'consumo'], 'US7427181091'],
  ['pep', 'PepsiCo Inc. (PEP)', 'PepsiCo, Inc.', 'PEP', 'NASDAQ (EE.UU.)', 'Bebidas y snacks globales (Lay’s, Doritos, Quaker, Pepsi).', ['pepsi', 'pepsico', 'pep', 'dividendos', 'consumo']],
  ['mcd', 'McDonald’s Corp. (MCD)', 'McDonald’s Corporation', 'MCD', 'NYSE (EE.UU.)', 'Mayor franquicia de restauración rápida y cartera inmobiliaria global.', ['mcdonalds', 'mcd', 'restauracion', 'dividendos']],
  ['sbux', 'Starbucks Corp. (SBUX)', 'Starbucks Corporation', 'SBUX', 'NASDAQ (EE.UU.)', 'Cadena internacional de cafeterías y marca global de consumo.', ['starbucks', 'sbux', 'cafe', 'consumo']],
  ['nke', 'NIKE Inc. (NKE)', 'NIKE, Inc.', 'NKE', 'NYSE (EE.UU.)', 'Líder mundial en calzado, ropa y equipamiento deportivo.', ['nike', 'nke', 'deporte', 'consumo']],
  ['hd', 'The Home Depot (HD)', 'The Home Depot, Inc.', 'HD', 'NYSE (EE.UU.)', 'Mayor cadena minorista de bricolaje y mejoras del hogar.', ['home depot', 'hd', 'retail', 'dividendos']],
  ['low', 'Lowe’s Companies (LOW)', 'Lowe’s Companies, Inc.', 'LOW', 'NYSE (EE.UU.)', 'Distribución de mejoras para el hogar y Dividend King.', ['lowes', 'low', 'retail', 'dividendos']],
  ['dis', 'The Walt Disney Company (DIS)', 'The Walt Disney Company', 'DIS', 'NYSE (EE.UU.)', 'Parques temáticos, estudios de cine, ESPN y Disney+.', ['disney', 'dis', 'entretenimiento', 'streaming']],
  ['spot', 'Spotify Technology (SPOT)', 'Spotify Technology S.A.', 'SPOT', 'NYSE (EE.UU.)', 'Plataforma líder mundial de música, podcasts y audiolibros.', ['spotify', 'spot', 'musica', 'streaming']],
  ['uber', 'Uber Technologies (UBER)', 'Uber Technologies, Inc.', 'UBER', 'NYSE (EE.UU.)', 'Movilidad urbana, reparto Uber Eats y logística autónoma.', ['uber', 'movilidad', 'delivery', 'tech']],
  ['abnb', 'Airbnb Inc. (ABNB)', 'Airbnb, Inc.', 'ABNB', 'NASDAQ (EE.UU.)', 'Marketplace global de alojamientos turísticos y experiencias.', ['airbnb', 'abnb', 'viajes', 'turismo']],
  ['bkng', 'Booking Holdings (BKNG)', 'Booking Holdings Inc.', 'BKNG', 'NASDAQ (EE.UU.)', 'Líder mundial en reservas de viajes online (Booking.com, Kayak).', ['booking', 'bkng', 'viajes', 'turismo']],
  ['cmg', 'Chipotle Mexican Grill (CMG)', 'Chipotle Mexican Grill, Inc.', 'CMG', 'NYSE (EE.UU.)', 'Cadena estadounidense de comida rápida saludable de alto crecimiento.', ['chipotle', 'cmg', 'restauracion', 'consumo']],
  ['pm', 'Philip Morris International (PM)', 'Philip Morris International Inc.', 'PM', 'NYSE (EE.UU.)', 'Productos sin humo (IQOS, ZYN) con alta rentabilidad por dividendo.', ['philip morris', 'pm', 'dividendos', 'consumo']],
  ['mo', 'Altria Group (MO)', 'Altria Group, Inc.', 'MO', 'NYSE (EE.UU.)', 'Consumo defensivo en EE.UU. con dividendo históricamente elevado.', ['altria', 'mo', 'dividendos']],
  ['tgt', 'Target Corp. (TGT)', 'Target Corporation', 'TGT', 'NYSE (EE.UU.)', 'Grandes almacenes minoristas en EE.UU. y Dividend King.', ['target', 'tgt', 'retail', 'dividendos']],
  ['meli', 'MercadoLibre Inc. (MELI)', 'MercadoLibre, Inc.', 'MELI', 'NASDAQ (EE.UU.)', 'E-commerce y fintech (Mercado Pago) dominante en Latinoamérica.', ['mercadolibre', 'meli', 'ecommerce', 'fintech', 'latam']],

  // =========================================================================
  // 6. EE.UU. · ENERGÍA, INDUSTRIA, DEFENSA Y REITS (17)
  // =========================================================================
  ['xom', 'Exxon Mobil Corp. (XOM)', 'Exxon Mobil Corporation', 'XOM', 'NYSE (EE.UU.)', 'Mayor petrolera y gasista integrada cotizada de Occidente.', ['exxon', 'xom', 'energia', 'petroleo', 'dividendos']],
  ['cvx', 'Chevron Corp. (CVX)', 'Chevron Corporation', 'CVX', 'NYSE (EE.UU.)', 'Energía integrada global con sólido historial de dividendos.', ['chevron', 'cvx', 'energia', 'petroleo', 'dividendos']],
  ['nee', 'NextEra Energy (NEE)', 'NextEra Energy, Inc.', 'NEE', 'NYSE (EE.UU.)', 'Mayor generador de energía solar/eólica y eléctrica regulada de EE.UU.', ['nextera', 'nee', 'renovables', 'utilities']],
  ['ge', 'GE Aerospace (GE)', 'General Electric Company (GE Aerospace)', 'GE', 'NYSE (EE.UU.)', 'Motores de aviación comercial y militar de referencia mundial.', ['ge', 'general electric', 'aviacion', 'aeroespacial']],
  ['cat', 'Caterpillar Inc. (CAT)', 'Caterpillar Inc.', 'CAT', 'NYSE (EE.UU.)', 'Maquinaria pesada, minería, construcción y generación eléctrica.', ['caterpillar', 'cat', 'industria', 'dividendos']],
  ['de', 'Deere & Company (DE)', 'Deere & Company', 'DE', 'NYSE (EE.UU.)', 'Maquinaria agrícola de precisión y automatización (John Deere).', ['john deere', 'deere', 'de', 'industria']],
  ['hon', 'Honeywell International (HON)', 'Honeywell International Inc.', 'HON', 'NASDAQ (EE.UU.)', 'Aeroespacial, automatización industrial y transición energética.', ['honeywell', 'hon', 'industria', 'aeroespacial']],
  ['unp', 'Union Pacific (UNP)', 'Union Pacific Corporation', 'UNP', 'NYSE (EE.UU.)', 'Red ferroviaria de mercancías clave en Estados Unidos.', ['union pacific', 'unp', 'ferrocarril', 'logistica']],
  ['ups', 'United Parcel Service (UPS)', 'United Parcel Service, Inc.', 'UPS', 'NYSE (EE.UU.)', 'Paquetería global y logística con dividendo consolidado.', ['ups', 'logistica', 'dividendos']],
  ['ba', 'The Boeing Company (BA)', 'The Boeing Company', 'BA', 'NYSE (EE.UU.)', 'Fabricación de aviones comerciales, defensa y sistemas espaciales.', ['boeing', 'ba', 'aviacion', 'aeroespacial']],
  ['lmt', 'Lockheed Martin (LMT)', 'Lockheed Martin Corporation', 'LMT', 'NYSE (EE.UU.)', 'Líder mundial en aeroespacial y defensa (F-35, satélites).', ['lockheed', 'lmt', 'defensa', 'aeroespacial']],
  ['rtx', 'RTX Corporation (RTX)', 'RTX Corporation', 'RTX', 'NYSE (EE.UU.)', 'Motores Pratt & Whitney, aviónica Collins y defensa Raytheon.', ['rtx', 'raytheon', 'defensa', 'aeroespacial']],
  ['noc', 'Northrop Grumman (NOC)', 'Northrop Grumman Corporation', 'NOC', 'NYSE (EE.UU.)', 'Tecnología aeroespacial, sistemas autónomos y defensa.', ['northrop', 'noc', 'defensa', 'aeroespacial']],
  ['o', 'Realty Income (O)', 'Realty Income Corporation', 'O', 'NYSE (EE.UU.)', 'REIT inmobiliario comercial famoso por pagar dividendo mensual.', ['realty income', 'o', 'reit', 'inmobiliario', 'dividendo mensual']],
  ['amt', 'American Tower (AMT)', 'American Tower Corporation', 'AMT', 'NYSE (EE.UU.)', 'REIT global de torres de telecomunicaciones y centros de datos.', ['american tower', 'amt', 'reit', 'torres']],
  ['pld', 'Prologis Inc. (PLD)', 'Prologis, Inc.', 'PLD', 'NYSE (EE.UU.)', 'Mayor REIT logístico y de naves industriales del mundo.', ['prologis', 'pld', 'reit', 'logistica']],
  ['eqix', 'Equinix Inc. (EQIX)', 'Equinix, Inc.', 'EQIX', 'NASDAQ (EE.UU.)', 'REIT global líder en centros de datos e interconexión cloud.', ['equinix', 'eqix', 'reit', 'centros de datos', 'ia']],

  // =========================================================================
  // 7. EUROPA · LÍDERES BURSÁTILES (20)
  // =========================================================================
  ['asml', 'ASML Holding (ASML)', 'ASML Holding N.V.', 'ASML', 'Euronext Amsterdam', 'Monopolio europeo en máquinas de litografía EUV para chips.', ['asml', 'europa', 'semiconductores', 'holanda'], 'NL0010273215'],
  ['sap', 'SAP SE (SAP)', 'SAP SE', 'SAP', 'XETRA (Alemania)', 'Líder europeo en software empresarial ERP y nube.', ['sap', 'europa', 'software', 'alemania'], 'DE0007164600'],
  ['nvo', 'Novo Nordisk (NOVO-B)', 'Novo Nordisk A/S', 'NOVO-B', 'Nasdaq Copenhagen', 'Farmacéutica europea líder en diabetes y salud metabólica.', ['novo', 'novo nordisk', 'salud', 'europa', 'dinamarca'], 'DK0062498333'],
  ['lvmh', 'LVMH Moët Hennessy Louis Vuitton (MC)', 'LVMH Moët Hennessy Louis Vuitton SE', 'MC', 'Euronext Paris', 'Conglomerado europeo líder mundial en bienes de lujo.', ['lvmh', 'lujo', 'europa', 'francia'], 'FR0000121014'],
  ['nesn', 'Nestlé S.A. (NESN)', 'Nestlé S.A.', 'NESN', 'SIX Swiss Exchange', 'Gigante suizo de alimentación y consumo defensivo.', ['nestle', 'nesn', 'suiza', 'consumo'], 'CH0038863350'],
  ['rms', 'Hermès International (RMS)', 'Hermès International SCA', 'RMS', 'Euronext Paris', 'Casa francesa de ultra-lujo con altísimos márgenes y caja neta.', ['hermes', 'rms', 'lujo', 'francia']],
  ['loreal', 'L’Oréal S.A. (OR)', 'L’Oréal S.A.', 'OR', 'Euronext Paris', 'Líder mundial en cosmética, dermatología y cuidado personal.', ['loreal', 'cosmetica', 'francia', 'consumo']],
  ['tte', 'TotalEnergies SE (TTE)', 'TotalEnergies SE', 'TTE', 'Euronext Paris', 'Energética multi-energía europea con dividendo atractivo.', ['totalenergies', 'tte', 'energia', 'francia', 'dividendos']],
  ['air', 'Airbus SE (AIR)', 'Airbus SE', 'AIR', 'Euronext Paris', 'Fabricante europeo líder de aviación comercial, helicópteros y espacio.', ['airbus', 'air', 'aviacion', 'europa', 'defensa']],
  ['su', 'Schneider Electric (SU)', 'Schneider Electric SE', 'SU', 'Euronext Paris', 'Electrificación, automatización industrial y centros de datos.', ['schneider', 'su', 'energia', 'industria', 'ia']],
  ['airliquide', 'Air Liquide (AI)', 'L’Air Liquide S.A.', 'AI.PA', 'Euronext Paris', 'Gases industriales, hidrógeno y salud con acciones gratuitas periódicas.', ['air liquide', 'gases', 'francia', 'dividendos']],
  ['sanofi', 'Sanofi S.A. (SAN.PA)', 'Sanofi S.A.', 'SAN.PA', 'Euronext Paris', 'Multinacional farmacéutica francesa de vacunas e inmunología.', ['sanofi', 'farma', 'francia', 'dividendos']],
  ['sie', 'Siemens AG (SIE)', 'Siemens Aktiengesellschaft', 'SIE', 'XETRA (Alemania)', 'Automatización industrial, software digital, movilidad y energía.', ['siemens', 'sie', 'alemania', 'industria']],
  ['alv', 'Allianz SE (ALV)', 'Allianz SE', 'ALV', 'XETRA (Alemania)', 'Aseguradora líder europea y gestora global (PIMCO).', ['allianz', 'alv', 'seguros', 'alemania', 'dividendos']],
  ['dte', 'Deutsche Telekom (DTE)', 'Deutsche Telekom AG', 'DTE', 'XETRA (Alemania)', 'Telecomunicaciones líder en Europa y accionista mayoritario de T-Mobile US.', ['deutsche telekom', 'dte', 'telecom', 'alemania']],
  ['rhm', 'Rheinmetall AG (RHM)', 'Rheinmetall AG', 'RHM', 'XETRA (Alemania)', 'Referente europeo en defensa terrestre, munición y sistemas militares.', ['rheinmetall', 'rhm', 'defensa', 'alemania']],
  ['race', 'Ferrari N.V. (RACE)', 'Ferrari N.V.', 'RACE', 'Euronext Milan / NYSE', 'Marca icónica de deportivos de lujo con poder de fijación de precios.', ['ferrari', 'race', 'lujo', 'italia', 'automocion']],
  ['adyen', 'Adyen N.V. (ADYEN)', 'Adyen N.V.', 'ADYEN', 'Euronext Amsterdam', 'Plataforma tecnológica europea de pagos para grandes empresas.', ['adyen', 'pagos', 'fintech', 'holanda']],
  ['azn', 'AstraZeneca plc (AZN)', 'AstraZeneca PLC', 'AZN', 'London Stock Exchange', 'Farmacéutica británica líder en oncología y biofarmacia.', ['astrazeneca', 'azn', 'farma', 'uk']],
  ['shel', 'Shell plc (SHEL)', 'Shell plc', 'SHEL', 'London Stock Exchange', 'Energética global de gas natural licuado, petróleo y renovables.', ['shell', 'shel', 'energia', 'uk', 'dividendos']],

  // =========================================================================
  // 8. ESPAÑA · IBEX 35 Y MERCADO CONTINUO (12)
  // =========================================================================
  ['itx', 'Inditex (ITX)', 'Industria de Diseño Textil, S.A. (Inditex)', 'ITX', 'Bolsa de Madrid (BME)', 'Grupo textil español líder mundial (Zara, Massimo Dutti, Pull&Bear...).', ['inditex', 'itx', 'ibex', 'espana', 'zara'], 'ES0148396007', 'MyInvestor'],
  ['ibe', 'Iberdrola (IBE)', 'Iberdrola, S.A.', 'IBE', 'Bolsa de Madrid (BME)', 'Eléctrica, redes y renovables líder en España, Europa y EE.UU.', ['iberdrola', 'ibe', 'dividendos', 'espana', 'electricas'], 'ES0144580Y14', 'MyInvestor'],
  ['san', 'Banco Santander (SAN)', 'Banco Santander, S.A.', 'SAN', 'Bolsa de Madrid (BME)', 'Gran banca comercial internacional del IBEX 35.', ['santander', 'san', 'banca', 'espana'], 'ES0113900J37', 'MyInvestor'],
  ['bbva', 'BBVA (BBVA)', 'Banco Bilbao Vizcaya Argentaria, S.A.', 'BBVA', 'Bolsa de Madrid (BME)', 'Grupo financiero español con fuerte presencia en España y Latinoamérica.', ['bbva', 'banca', 'espana'], 'ES0113211835', 'MyInvestor'],
  ['ams', 'Amadeus IT Group (AMS)', 'Amadeus IT Group, S.A.', 'AMS', 'Bolsa de Madrid (BME)', 'Tecnológica española líder global en software para aerolíneas y viajes.', ['amadeus', 'ams', 'ibex', 'espana', 'tech'], 'ES0109067019', 'MyInvestor'],
  ['cabk', 'CaixaBank (CABK)', 'CaixaBank, S.A.', 'CABK', 'Bolsa de Madrid (BME)', 'Líder en banca minorista y seguros en España.', ['caixabank', 'cabk', 'banca', 'espana', 'ibex'], undefined, 'MyInvestor'],
  ['aena', 'Aena (AENA)', 'Aena S.M.E., S.A.', 'AENA', 'Bolsa de Madrid (BME)', 'Mayor operador aeroportuario del mundo por número de pasajeros.', ['aena', 'aeropuertos', 'espana', 'ibex', 'dividendos'], undefined, 'MyInvestor'],
  ['fer', 'Ferrovial SE (FER)', 'Ferrovial SE', 'FER', 'BME / Euronext / NASDAQ', 'Infraestructuras de transporte, autopistas y aeropuertos internacionales.', ['ferrovial', 'fer', 'infraestructuras', 'espana', 'ibex'], undefined, 'MyInvestor'],
  ['tef', 'Telefónica (TEF)', 'Telefónica, S.A.', 'TEF', 'Bolsa de Madrid (BME)', 'Operadora de telecomunicaciones en España, Europa y Latinoamérica.', ['telefonica', 'tef', 'telecom', 'espana', 'dividendos'], undefined, 'MyInvestor'],
  ['rep', 'Repsol (REP)', 'Repsol, S.A.', 'REP', 'Bolsa de Madrid (BME)', 'Grupo multienergético español con fuerte política de dividendos y recompras.', ['repsol', 'rep', 'energia', 'espana', 'dividendos'], undefined, 'MyInvestor'],
  ['idr', 'Indra Sistemas (IDR)', 'Indra Sistemas, S.A.', 'IDR', 'Bolsa de Madrid (BME)', 'Tecnología, defensa, espacio y gestión de tráfico aéreo.', ['indra', 'idr', 'defensa', 'espana', 'ibex'], undefined, 'MyInvestor'],
  ['puig', 'Puig Brands (PUIG)', 'Puig Brands, S.A.', 'PUIG', 'Bolsa de Madrid (BME)', 'Grupo español de perfumería, moda y cosmética de lujo.', ['puig', 'lujo', 'espana', 'ibex'], undefined, 'MyInvestor'],

  // =========================================================================
  // 9. ASIA Y EMERGENTES (10)
  // =========================================================================
  ['tm', 'Toyota Motor Corp. (TM)', 'Toyota Motor Corporation', 'TM', 'NYSE ADR / Tokio', 'Mayor fabricante mundial de automóviles e híbridos.', ['toyota', 'tm', 'japon', 'automocion']],
  ['sony', 'Sony Group Corp. (SONY)', 'Sony Group Corporation', 'SONY', 'NYSE ADR / Tokio', 'PlayStation, música, cine, anime y sensores de imagen.', ['sony', 'playstation', 'japon', 'gaming']],
  ['ntdoy', 'Nintendo Co., Ltd. (7974.T)', 'Nintendo Co., Ltd.', '7974.T', 'Bolsa de Tokio / OTC', 'Creador de consolas y franquicias icónicas (Mario, Zelda, Pokémon).', ['nintendo', 'gaming', 'videojuegos', 'japon']],
  ['baba', 'Alibaba Group (BABA)', 'Alibaba Group Holding Limited', 'BABA', 'NYSE ADR / HKEX', 'E-commerce, logística y computación en la nube líder en China.', ['alibaba', 'baba', 'china', 'ecommerce', 'cloud']],
  ['tcehy', 'Tencent Holdings (0700.HK)', 'Tencent Holdings Limited', '0700.HK', 'HKEX / OTC', 'WeChat, videojuegos globales, pagos digitales e IA en China.', ['tencent', 'wechat', 'china', 'gaming']],
  ['pdd', 'PDD Holdings / Temu (PDD)', 'PDD Holdings Inc.', 'PDD', 'NASDAQ ADR', 'Propietaria de Pinduoduo y el marketplace internacional Temu.', ['pdd', 'temu', 'pinduoduo', 'china', 'ecommerce']],
  ['byd', 'BYD Company (1211.HK)', 'BYD Company Limited', '1211.HK', 'HKEX / OTC', 'Líder mundial en vehículos eléctricos, híbridos enchufables y baterías.', ['byd', 'ev', 'baterias', 'china', 'coches electricos']],
  ['samsung', 'Samsung Electronics (005930.KS)', 'Samsung Electronics Co., Ltd.', '005930.KS', 'Korea Exchange / GDR', 'Semiconductores, pantallas OLED, smartphones y electrónica.', ['samsung', 'corea', 'semiconductores', 'tech']],
  ['hdb', 'HDFC Bank (HDB)', 'HDFC Bank Limited', 'HDB', 'NYSE ADR / India', 'Mayor banco privado de India por capitalización.', ['hdfc', 'hdb', 'india', 'banca']],
  ['se', 'Sea Limited (SE)', 'Sea Limited', 'SE', 'NYSE (EE.UU.)', 'Shopee (e-commerce), Garena (gaming) y SeaMoney en el Sudeste Asiático.', ['sea limited', 'se', 'shopee', 'asia', 'ecommerce']],
];

export const STOCKS_CATALOG: readonly CatalogProduct[] =
  STOCK_SEEDS.map(buildStockProduct);