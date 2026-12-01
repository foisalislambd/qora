export interface Messages {
  connectWallet: string
  connecting: string
  installed: string
  recent: string
  allWallets: string
  scanWithPhone: string
  copyLink: string
  copied: string
  openWallet: string
  getWallet: string
  retry: string
  back: string
  close: string
  disconnect: string
  switchNetwork: string
  wrongNetwork: string
  requestRejected: string
  confirmInWallet: string
  account: string
  searchWallets: string
  noWallets: string
  walletConnectUnavailable: string
}

export const en: Messages = {
  connectWallet: 'Connect Wallet',
  connecting: 'Connecting…',
  installed: 'Installed',
  recent: 'Recent',
  allWallets: 'All wallets',
  scanWithPhone: 'Scan with your phone’s wallet',
  copyLink: 'Copy link',
  copied: 'Copied!',
  openWallet: 'Open wallet',
  getWallet: 'Get a wallet',
  retry: 'Try again',
  back: 'Back',
  close: 'Close',
  disconnect: 'Disconnect',
  switchNetwork: 'Switch network',
  wrongNetwork: 'Wrong network',
  requestRejected: 'Request was rejected',
  confirmInWallet: 'Confirm the connection in your wallet',
  account: 'Account',
  searchWallets: 'Search wallets',
  noWallets: 'No wallets found',
  walletConnectUnavailable: 'Mobile wallets need a WalletConnect projectId',
}

export const bn: Messages = {
  connectWallet: 'ওয়ালেট সংযুক্ত করুন',
  connecting: 'সংযুক্ত হচ্ছে…',
  installed: 'ইনস্টল করা',
  recent: 'সাম্প্রতিক',
  allWallets: 'সব ওয়ালেট',
  scanWithPhone: 'ফোনের ওয়ালেট দিয়ে স্ক্যান করুন',
  copyLink: 'লিংক কপি করুন',
  copied: 'কপি হয়েছে!',
  openWallet: 'ওয়ালেট খুলুন',
  getWallet: 'ওয়ালেট নিন',
  retry: 'আবার চেষ্টা করুন',
  back: 'পেছনে',
  close: 'বন্ধ করুন',
  disconnect: 'সংযোগ বিচ্ছিন্ন করুন',
  switchNetwork: 'নেটওয়ার্ক বদলান',
  wrongNetwork: 'ভুল নেটওয়ার্ক',
  requestRejected: 'অনুরোধ বাতিল করা হয়েছে',
  confirmInWallet: 'আপনার ওয়ালেটে সংযোগ নিশ্চিত করুন',
  account: 'অ্যাকাউন্ট',
  searchWallets: 'ওয়ালেট খুঁজুন',
  noWallets: 'কোনো ওয়ালেট পাওয়া যায়নি',
  walletConnectUnavailable: 'মোবাইল ওয়ালেটের জন্য WalletConnect projectId দরকার',
}

export const es: Messages = {
  connectWallet: 'Conectar billetera',
  connecting: 'Conectando…',
  installed: 'Instalada',
  recent: 'Reciente',
  allWallets: 'Todas las billeteras',
  scanWithPhone: 'Escanea con la billetera de tu teléfono',
  copyLink: 'Copiar enlace',
  copied: '¡Copiado!',
  openWallet: 'Abrir billetera',
  getWallet: 'Obtener una billetera',
  retry: 'Reintentar',
  back: 'Atrás',
  close: 'Cerrar',
  disconnect: 'Desconectar',
  switchNetwork: 'Cambiar red',
  wrongNetwork: 'Red incorrecta',
  requestRejected: 'Solicitud rechazada',
  confirmInWallet: 'Confirma la conexión en tu billetera',
  account: 'Cuenta',
  searchWallets: 'Buscar billeteras',
  noWallets: 'No se encontraron billeteras',
  walletConnectUnavailable: 'Las billeteras móviles necesitan un projectId de WalletConnect',
}

export const hi: Messages = {
  connectWallet: 'वॉलेट कनेक्ट करें',
  connecting: 'कनेक्ट हो रहा है…',
  installed: 'इंस्टॉल',
  recent: 'हाल का',
  allWallets: 'सभी वॉलेट',
  scanWithPhone: 'फ़ोन के वॉलेट से स्कैन करें',
  copyLink: 'लिंक कॉपी करें',
  copied: 'कॉपी हो गया!',
  openWallet: 'वॉलेट खोलें',
  getWallet: 'वॉलेट पाएं',
  retry: 'फिर से कोशिश करें',
  back: 'वापस',
  close: 'बंद करें',
  disconnect: 'डिस्कनेक्ट',
  switchNetwork: 'नेटवर्क बदलें',
  wrongNetwork: 'गलत नेटवर्क',
  requestRejected: 'अनुरोध अस्वीकार किया गया',
  confirmInWallet: 'अपने वॉलेट में कनेक्शन की पुष्टि करें',
  account: 'खाता',
  searchWallets: 'वॉलेट खोजें',
  noWallets: 'कोई वॉलेट नहीं मिला',
  walletConnectUnavailable: 'मोबाइल वॉलेट के लिए WalletConnect projectId चाहिए',
}

export const zh: Messages = {
  connectWallet: '连接钱包',
  connecting: '连接中…',
  installed: '已安装',
  recent: '最近',
  allWallets: '所有钱包',
  scanWithPhone: '使用手机钱包扫描',
  copyLink: '复制链接',
  copied: '已复制！',
  openWallet: '打开钱包',
  getWallet: '获取钱包',
  retry: '重试',
  back: '返回',
  close: '关闭',
  disconnect: '断开连接',
  switchNetwork: '切换网络',
  wrongNetwork: '网络错误',
  requestRejected: '请求被拒绝',
  confirmInWallet: '请在钱包中确认连接',
  account: '账户',
  searchWallets: '搜索钱包',
  noWallets: '未找到钱包',
  walletConnectUnavailable: '移动钱包需要 WalletConnect projectId',
}

export const locales = { en, bn, es, hi, zh }
export type Locale = keyof typeof locales

export function getMessages(locale: Locale | Messages = 'en', overrides: Partial<Messages> = {}): Messages {
  const base = typeof locale === 'string' ? (locales[locale] ?? en) : locale
  return { ...en, ...base, ...overrides }
}
