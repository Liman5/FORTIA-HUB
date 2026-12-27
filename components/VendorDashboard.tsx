"use client";

import React, { useState } from 'react';
import { 
  Store, 
  ShoppingBag, 
  DollarSign, 
  Plus, 
  Edit, 
  Trash2, 
  Eye, 
  EyeOff, 
  CheckCircle2, 
  TrendingUp, 
  ArrowUpRight,
  Award, 
  Settings, 
  Smartphone, 
  Clock, 
  ExternalLink,
  ShieldCheck,
  PackageCheck,
  ArrowRight,
  ArrowLeft,
  Check,
  BadgeCheck,
  Copyright,
  FileCheck,
  AlertTriangle,
  X,
  Share2,
  QrCode,
  Search,
  Info
} from 'lucide-react';
import { 
  VendorStore, 
  MarketplaceProduct, 
  MarketplaceOrder, 
  PayoutRequest, 
  DigitalProductType 
} from '../types';
import { CategorySelect, buildCourseCategoryOptions, slugifyCategory } from './CategorySelect';
import { useCatalog } from '@/lib/store/domains/contexts';
import { SellerOverview } from "./dashboard/SellerOverview";
import { ProductAnalyticsModal } from "./dashboard/ProductAnalyticsModal";
import { StoreQrCode } from "./dashboard/StoreQrCode";
import { storeHref } from "@/lib/data/storeSlug";
import { ProductImageUploader } from './ProductImageUploader';
import { ProductDeliverableUploader, DeliverableFile } from './ProductDeliverableUploader';
import { StoreImageUploader } from './StoreImageUploader';
import { enhanceTitle, enhanceDescription, enhanceFeatures } from '../utils/aiEnhancer';
import { SuccessConfirmationModal } from './SuccessConfirmationModal';
import { ContentCover } from "@/components/discovery/ContentCover";
import { FortiaArtwork } from "@/components/discovery/FortiaArtwork";
import { useAppStore } from "@/lib/store/AppStore";
import { formatDisplayPrice, formatDisplayUsd, usdToFcfa } from "@/lib/data/currency";
import { useDisplayMoneyConfig } from "@/lib/store/useDisplayCurrency";
import styles from "./vendor-workspace.module.css";

function searchText(value: string) {
  return value.toLocaleLowerCase("fr-FR").normalize("NFD").replace(/\p{M}/gu, "");
}

/**
 * Codes acceptés par l'enum SQL `product_type`. Le type technique enregistré
 * doit rester valide même si la catégorie affichée provient de la taxonomie
 * des formations (crypto, IA, marketing…).
 */
const PRODUCT_TYPE_CODES = new Set([
  'ebook',
  'canva_template',
  'ai_prompts',
  'whitepaper',
  'business_plan',
  'contract',
  'pitch_deck',
  'premium_pack',
  'course',
]);

/** Type technique correspondant à la catégorie choisie par le vendeur. */
function productTypeForCategory(code: string, label: string): DigitalProductType {
  if (PRODUCT_TYPE_CODES.has(code)) return code as DigitalProductType;
  const lower = `${code} ${label}`.toLowerCase();
  if (lower.includes('formation') || lower.includes('video') || lower.includes('vidéo')) {
    return 'course' as DigitalProductType;
  }
  return 'ebook';
}

interface VendorDashboardProps {
 productNet?:Record<string,number>;section?:string;available?:number;embedded?:boolean;
  store: VendorStore;
  products: MarketplaceProduct[];
  orders: MarketplaceOrder[];
  payoutRequests: PayoutRequest[];
  onUpdateStore: (updatedStore: VendorStore) => void;
  onAddProduct: (newProduct: MarketplaceProduct) => void;
  onUpdateProduct: (updatedProduct: MarketplaceProduct) => void;
  onDeleteProduct: (productId: string) => void;
  onRequestPayout: (payout: PayoutRequest) => void;
  onViewPublicStore: () => void;
}

export const VendorDashboard: React.FC<VendorDashboardProps> = ({
  store,
  products = [],
  orders = [],
  payoutRequests = [],productNet,section="products",available=0,embedded=false,
  onUpdateStore,
  onAddProduct,
  onUpdateProduct,
  onDeleteProduct,
  onRequestPayout,
  onViewPublicStore
}) => {
  const { siteContent } = useAppStore();
  const money = useDisplayMoneyConfig(siteContent);
  const [activeTab, setActiveTab] = useState<'analytics' | 'products' | 'orders' | 'settings'> (section==='shop'?'settings':section==='orders'?'orders':section==='withdraw'?'analytics':'products');
  const [showSuccess, setShowSuccess] = useState(false);
  /* Partage de la boutique publique : lien copié ou feuille de partage native. */
  const [shareNotice, setShareNotice] = useState('');
  /* QR code de la boutique (généré localement). */
  const [showQr, setShowQr] = useState(false);

  const handleShareStore = async () => {
    const url = `${typeof window !== 'undefined' ? window.location.origin : ''}${storeHref(store)}`;
    try {
      const navigatorWithShare = typeof navigator !== 'undefined' ? (navigator as Navigator & { share?: (data: ShareData) => Promise<void> }) : null;
      if (navigatorWithShare?.share) {
        await navigatorWithShare.share({
          title: store.name,
          text: `Découvrez ${store.name} sur FORTIA HUB`,
          url,
        });
        return;
      }
      await navigator.clipboard.writeText(url);
      setShareNotice('Lien de la boutique copié !');
    } catch {
      setShareNotice('Partage indisponible sur cet appareil.');
    }
    window.setTimeout(() => setShareNotice(''), 2600);
  };
  // Règles de publication (point d'information anti-abus)
  const [showRules, setShowRules] = useState(false);

  // Filter items belonging to this store (robuste : storeId OU storeName)
  const storeProducts = (products || []).filter(
    (p) => p.storeId === store?.id || p.storeName === store?.name
  );
  const storeOrders = (orders || []).filter(
    (o) => o.storeId === store?.id || o.storeName === store?.name
  );

  /* ---- Catalogue : recherche, filtre de statut, sélection multiple, analyse ---- */
  const [productQuery, setProductQuery] = useState('');
  const [productStatus, setProductStatus] = useState<'all' | 'published' | 'draft'>('all');
  const [productCategory, setProductCategory] = useState("");
  const [selectedProducts, setSelectedProducts] = useState<string[]>([]);
  const [analyticsProductId, setAnalyticsProductId] = useState<string | null>(null);
  const [orderQuery, setOrderQuery] = useState('');
  const [orderStatus, setOrderStatus] = useState<string>('all');

  const productCategories = [...new Set(storeProducts.map((product) => product.typeLabel?.trim()).filter(Boolean))]
    .sort((a, b) => a.localeCompare(b, "fr"));
  const effectiveProductCategory = productCategories.includes(productCategory) ? productCategory : "";
  const filteredStoreProducts = storeProducts.filter((product) => {
    const query = searchText(productQuery.trim());
    const matchesQuery =
      !query ||
      searchText(`${product.title} ${product.description} ${product.typeLabel}`).includes(query);
    const matchesStatus =
      productStatus === 'all' ||
      (productStatus === 'published' ? product.isPublished : !product.isPublished);
    return matchesQuery && matchesStatus && (!effectiveProductCategory || product.typeLabel?.trim() === effectiveProductCategory);
  });

  const filteredStoreOrders = storeOrders.filter((order) => {
    const query = orderQuery.trim().toLowerCase();
    const matchesQuery =
      !query ||
      `${order.orderNumber} ${order.buyerName} ${order.buyerEmail} ${order.productTitle}`
        .toLowerCase()
        .includes(query);
    const matchesStatus = orderStatus === 'all' || order.status === orderStatus;
    return matchesQuery && matchesStatus;
  });

  const orderStatuses = Array.from(new Set(storeOrders.map((order) => order.status)));

  const toggleProductSelection = (id: string) =>
    setSelectedProducts((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );

  /** Publication / dépublication groupée (persistée produit par produit). */
  /** État d'ouverture de la boutique (les ventes sont bloquées en pause). */
  const isStoreOpen = store?.isOpen !== false;
  const publishedCount = storeProducts.filter((product) => product.isPublished).length;

  const handleToggleStoreOpen = () => {
    onUpdateStore({ ...store, isOpen: !isStoreOpen });
  };
  const bulkSetPublished = (isPublished: boolean) => {
    selectedProducts.forEach((id) => {
      const product = storeProducts.find((item) => item.id === id);
      if (product && product.isPublished !== isPublished) {
        onUpdateProduct({ ...product, isPublished });
      }
    });
    setSelectedProducts([]);
  };

  // Financial Calculations
  const netEarningsUsd=available/100;

  // Payout Drawer state
  const [showPayoutModal, setShowPayoutModal] = useState(section==='withdraw');
  const [payoutAmountUsd, setPayoutAmountUsd] = useState(20);
  const [payoutMethod, setPayoutMethod] = useState<'wave' | 'om' | 'paypal' | 'crypto'>('wave');
  const [payoutAccountDetails, setPayoutAccountDetails] = useState(store?.payoutInfo?.accountNumber || '');

  // Product Create/Edit Modal State
  const [showAddProductModal, setShowAddProductModal] = useState(false);
  const [editingProduct, setEditingProduct] = useState<MarketplaceProduct | null>(null);

  const [modalStep, setModalStep] = useState<1 | 2>(1);
  const [prodTitle, setProdTitle] = useState('');
  const [prodType, setProdType] = useState<DigitalProductType>('ebook');
  /**
   * Catégorie du produit : EXACTEMENT la même taxonomie que le formulaire
   * Formateur (catégories enregistrées en base + référentiel de secours).
   */
  const { courseCategories } = useCatalog();
  const categoryOptions = React.useMemo(
    () => buildCourseCategoryOptions(courseCategories as any),
    [courseCategories]
  );
  const [prodCategory, setProdCategory] = useState('');
  const [prodCategoryLabel, setProdCategoryLabel] = useState('');

  const selectCategory = (code: string, label: string) => {
    setProdCategory(code);
    setProdCategoryLabel(label);
    setProdType(productTypeForCategory(code, label));
  };
  const [prodPrice, setProdPrice] = useState<number>(25);
  const [prodFormat, setProdFormat] = useState('PDF');
  const [prodImage, setProdImage] = useState('');
  const [prodImages, setProdImages] = useState<string[]>([]);
  const [prodDesc, setProdDesc] = useState('');
  const [prodFeaturesStr, setProdFeaturesStr] = useState('Accès instantané 24/7\nMises à jour gratuites');
  const [prodIsPublished, setProdIsPublished] = useState(true);

  // Deliverable files state
  const [deliverableFiles, setDeliverableFiles] = useState<DeliverableFile[]>([]);
  const [downloadUrl, setDownloadUrl] = useState('');
  const [aiCounts, setAiCounts] = useState({ title: 0, desc: 0, feat: 0 });

  const handleEnhanceTitle = () => {
    const nextVal = enhanceTitle(prodTitle, prodType, aiCounts.title);
    setProdTitle(nextVal);
    setAiCounts(prev => ({ ...prev, title: prev.title + 1 }));
  };

  const handleEnhanceDesc = () => {
    const nextVal = enhanceDescription(prodDesc, prodTitle, aiCounts.desc);
    setProdDesc(nextVal);
    setAiCounts(prev => ({ ...prev, desc: prev.desc + 1 }));
  };

  const handleEnhanceFeatures = () => {
    const nextVal = enhanceFeatures(prodFeaturesStr, aiCounts.feat);
    setProdFeaturesStr(nextVal);
    setAiCounts(prev => ({ ...prev, feat: prev.feat + 1 }));
  };

  // Store Settings Form State
  const [editStoreName, setEditStoreName] = useState(store.name);
  const [editStoreLogo, setEditStoreLogo] = useState(store.logo);
  const [editStoreBanner, setEditStoreBanner] = useState(store.banner);
  const [editStoreDesc, setEditStoreDesc] = useState(store.description);
  const [editStorePayoutMethod, setEditStorePayoutMethod] = useState(store.payoutInfo?.method || 'mobile_money');
  const [editStorePayoutNumber, setEditStorePayoutNumber] = useState(store.payoutInfo?.accountNumber || '');

  const TYPE_LABELS: Record<string, string> = {
    ebook: 'eBook PDF',
    canva_template: 'Modèle Canva Pro',
    ai_prompts: 'Pack Prompts IA',
    whitepaper: 'White Paper PDF',
    business_plan: 'Business Plan',
    contract: 'Contrat Type',
    pitch_deck: 'Pitch Deck',
    pro_templates: 'Templates Pro',
    premium_pack: 'Pack Premium',
    course: 'Formation Vidéo',
    service: 'Service Freelance'
  };

  const handleOpenAddProduct = () => {
    setEditingProduct(null);
    setModalStep(1);
    setProdTitle('');
    const firstCategory = categoryOptions[0];
    selectCategory(firstCategory?.code || '', firstCategory?.label || '');
    setProdPrice(25);
    setProdFormat('PDF');
    setProdImage('');
    setProdImages([]);
    setProdDesc('');
    setProdFeaturesStr('Accès instantané 24/7\nMises à jour gratuites');
    setProdIsPublished(true);
    setDeliverableFiles([]);
    setDownloadUrl('');
    setAiCounts({ title: 0, desc: 0, feat: 0 });
    setShowAddProductModal(true);
  };

  React.useEffect(()=>{if(section==="new")handleOpenAddProduct()},[section]);
  const handleOpenEditProduct = (p: MarketplaceProduct) => {
    setEditingProduct(p);
    setModalStep(1);
    setProdTitle(p.title);
    // Catégorie : on retrouve celle enregistrée (code ou libellé) ; sinon on la
    // conserve telle quelle en mode « Autre catégorie ».
    const knownCategory = categoryOptions.find(
      (option) => option.code === String(p.type) || option.label === p.typeLabel
    );
    if (knownCategory) {
      selectCategory(knownCategory.code, knownCategory.label);
    } else if (p.typeLabel) {
      selectCategory(slugifyCategory(p.typeLabel), p.typeLabel);
    } else {
      setProdType(p.type as any);
    }
    setProdPrice(p.price);
    setProdFormat(p.fileFormat);
    setProdImage(p.image || '');
    setProdImages(Array.isArray(p.images) ? p.images : []);
    setProdDesc(p.description);
    setProdFeaturesStr(p.features ? p.features.join('\n') : '');
    setProdIsPublished(p.isPublished);
    setDeliverableFiles([
      {
        id: 'f-existing-1',
        name: `${p.title.replace(/\s+/g, '_')}_Livrables.${p.fileFormat.toLowerCase().includes('pdf') ? 'pdf' : 'zip'}`,
        size: p.fileSize || '15 Mo',
        type: p.fileFormat.toLowerCase().includes('pdf') ? 'application/pdf' : 'application/zip'
      }
    ]);
    setDownloadUrl(p.downloadUrl && p.downloadUrl !== '#' ? p.downloadUrl : '');
    setAiCounts({ title: 0, desc: 0, feat: 0 });
    setShowAddProductModal(true);
  };

  const handleSaveProduct = (e: React.FormEvent) => {
    e.preventDefault();
    if (!prodTitle) return;

    const featuresList = prodFeaturesStr.split('\n').filter(f => f.trim() !== '');

    if (editingProduct) {
      const updated: MarketplaceProduct = {
        ...editingProduct,
        title: prodTitle,
        type: prodType,
        typeLabel: prodCategoryLabel || TYPE_LABELS[prodType] || 'Fichier Numérique',
        price: Number(prodPrice),
        fileFormat: prodFormat,
        image: prodImage,
        bannerImage: '',
        images: prodImages,
        description: prodDesc,
        features: featuresList,
        isPublished: prodIsPublished
      };
      onUpdateProduct(updated);
      alert('Produit mis à jour dans la boutique !');
    } else {
      const newProd: MarketplaceProduct = {
        id: `mp-${Date.now()}`,
        storeId: store.id,
        storeName: store.name,
        storeLogo: store.logo,
        vendorId: store.vendorId,
        title: prodTitle,
        slug: prodTitle.toLowerCase().replace(/\s+/g, '-'),
        type: prodType,
        typeLabel: prodCategoryLabel || TYPE_LABELS[prodType] || 'Fichier Numérique',
        description: prodDesc || 'Ressource numérique d\'excellence prête au téléchargement.',
        price: Number(prodPrice),
        originalPrice: Number(prodPrice) * 1.5,
        fileFormat: prodFormat || 'PDF',
        fileSize: '15 MB',
        image: prodImage || '',
        bannerImage: '',
        images: prodImages,
        features: featuresList.length > 0 ? featuresList : ['Accès instantané 24/7', 'Mises à jour gratuites'],
        downloadUrl: '#',
        isPublished: prodIsPublished,
        isApproved: true,
        rating: 5.0,
        reviewsCount: 1,
        salesCount: 0,
        createdAt: new Date().toISOString().split('T')[0]
      };
      onAddProduct(newProd);
      alert('Nouveau produit publié dans votre boutique et sur la marketplace FORTIA HUB !');
    }

    setShowAddProductModal(false);
  };

  const handleTogglePublish = (p: MarketplaceProduct) => {
    const updated = { ...p, isPublished: !p.isPublished };
    onUpdateProduct(updated);
  };

  const handleSaveStoreSettings = (e: React.FormEvent) => {
    e.preventDefault();
    const updated: VendorStore = {
      ...store,
      name: editStoreName,
      logo: editStoreLogo,
      banner: editStoreBanner,
      description: editStoreDesc,
      payoutInfo: {
        ...store.payoutInfo,
        method: editStorePayoutMethod as any,
        accountNumber: editStorePayoutNumber
      }
    };
    onUpdateStore(updated);
    setShowSuccess(true);
  };

  const handleSubmitPayoutRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (payoutAmountUsd < 20) {
      alert('Le montant minimum de retrait est de $20 USD.');
      return;
    }

    const payout: PayoutRequest = {
      id: `pay-${Date.now()}`,
      storeId: store.id,
      storeName: store.name,
      vendorName: store.ownerName,
      amountUsd: Number(payoutAmountUsd),
      amountFcfa: Math.round(payoutAmountUsd * 600),
      payoutMethod: `${payoutMethod.toUpperCase()} (${payoutAccountDetails})`,
      accountDetails: payoutAccountDetails,
      requestedAt: new Date().toISOString().split('T')[0],
      status: 'En attente'
    };

    if(payoutAmountUsd>netEarningsUsd||!payoutAccountDetails.trim()){alert("Vérifiez le solde et vos coordonnées.");return}
    const result=await onRequestPayout(payout) as unknown as {success:boolean;error?:string};
    if(!result?.success){alert(result?.error||"Retrait non confirmé.");return}
    window.dispatchEvent(new Event("fortia:wallet"));
    setShowPayoutModal(false);
    alert('Demande de retrait transmise à l\'administration avec succès !');
  };

  return (
    <div className={`${styles.workspace} ${embedded ? styles.embeddedWorkspace : ""} fortia-flat`}>
      {/* Analyse produit (fenêtre) */}
      {analyticsProductId && (
        <ProductAnalyticsModal
          productId={analyticsProductId}
          onClose={() => setAnalyticsProductId(null)}
        />
      )}

      {showQr && (
        <StoreQrCode
          storeName={store.name}
          path={storeHref(store)}
          onClose={() => setShowQr(false)}
        />
      )}
      {!embedded && <div className={styles.container}>
        <header className={styles.hero}>
          {store.banner && <img src={store.banner} alt="" className={styles.heroBanner} />}
          <div className={styles.heroIdentity}>
            <span className={styles.logo}>
              {store.logo ? <img src={store.logo} alt="" /> : <Store size={24} aria-hidden="true" />}
            </span>
            <div className={styles.heroHeading}>
              <h1>{store.name}</h1>
              {store.ownerName && <p className={styles.heroOwner}>{store.ownerName}</p>}
              <div className={styles.heroBadges}>
                <span><Award size={12} aria-hidden="true" /> Vendeur Pro</span>
                <span><CheckCircle2 size={12} aria-hidden="true" /> {store.status === "active" ? "Boutique active" : store.status === "pending" ? "En validation" : "Suspendue"}</span>
                <span data-open={isStoreOpen}>{isStoreOpen ? "Ventes ouvertes" : "Ventes en pause"}</span>
              </div>
            </div>
          </div>
          <div>
            <div className={styles.heroActions}>
              <button type="button" onClick={handleOpenAddProduct} className={styles.heroPrimary}><Plus size={15} aria-hidden="true" /> Nouveau produit</button>
              <button type="button" onClick={onViewPublicStore}><ExternalLink size={14} aria-hidden="true" /> Voir la vitrine</button>
              <button type="button" onClick={handleShareStore}><Share2 size={14} aria-hidden="true" /> Partager</button>
              <button type="button" onClick={() => setShowQr(true)} title="QR code de la boutique"><QrCode size={14} aria-hidden="true" /> QR boutique</button>
              <button type="button" onClick={() => setShowRules(true)} title="Règles de publication" aria-label="Règles de publication"><Info size={14} aria-hidden="true" /> Règles</button>
            </div>
            {shareNotice && <p className={styles.feedback} role="status">{shareNotice}</p>}
          </div>
        </header>

        <dl className={`${styles.metrics} mt-3`} aria-label="Indicateurs de la boutique">
          {[
            { label: "Produits publiés", value: `${publishedCount}/${storeProducts.length}`, icon: ShoppingBag },
            { label: "Commandes", value: String(storeOrders.length), icon: PackageCheck },
            {
              label: "Gains enregistrés",
              value: formatDisplayUsd(storeOrders.reduce((sum, order) => sum + (Number(order.vendorEarningsUsd) || 0), 0), money),
              icon: TrendingUp,
            },
            {
              label: "Note boutique",
              value: Number(store.rating) > 0 ? `${Number(store.rating).toFixed(1)}/5` : "Pas encore notée",
              icon: Award,
            },
          ].map(({ label, value, icon: Icon }) => (
            <div className={styles.metric} key={label}>
              <i aria-hidden="true"><Icon size={14} /></i>
              <div><dt>{label}</dt><dd>{value}</dd></div>
            </div>
          ))}
        </dl>

        <div className={`${styles.salesNotice} mt-3`}>
          <div>
            <strong>{isStoreOpen ? "La boutique accepte les commandes" : "Les ventes sont en pause"}</strong>
            <p>{isStoreOpen ? "Les clients peuvent acheter vos produits." : "La vitrine reste publique, mais les achats sont bloqués."}</p>
          </div>
          <button type="button" className={styles.button} onClick={handleToggleStoreOpen} aria-pressed={!isStoreOpen}>
            {isStoreOpen ? "Mettre en pause" : "Réouvrir les ventes"}
          </button>
        </div>

        <nav className={`${styles.tabs} mt-2`} aria-label="Gestion de la boutique">
          {[
            { id: "analytics" as const, label: "Vue d’ensemble", icon: TrendingUp },
            { id: "products" as const, label: "Produits", icon: ShoppingBag, count: storeProducts.length },
            { id: "orders" as const, label: "Commandes", icon: PackageCheck, count: storeOrders.length },
            { id: "settings" as const, label: "Paramètres", icon: Settings },
          ].map(({ id, label, icon: Icon, count }) => (
            <button key={id} type="button" onClick={() => setActiveTab(id)} aria-pressed={activeTab === id}>
              <Icon size={15} aria-hidden="true" /> {label}
              {count !== undefined && <span className={styles.tabCount}>{count}</span>}
            </button>
          ))}
        </nav>
      </div>}
      {embedded && activeTab === "products" && <div className={styles.compactTools}>
        <strong>{store.name}</strong>
        <div className={styles.compactActions}>
          <button type="button" className={styles.button} onClick={onViewPublicStore}><ExternalLink size={14} /> Vitrine</button>
          <button type="button" className={styles.button} onClick={handleShareStore}><Share2 size={14} /> Partager</button>
          <button type="button" className={styles.button} onClick={() => setShowQr(true)}><QrCode size={14} /> QR</button>
          <button type="button" className={styles.button} onClick={() => setShowRules(true)}><Info size={14} /> Règles</button>
        </div>
        {shareNotice && <p className={styles.feedback} role="status">{shareNotice}</p>}
      </div>}
      {embedded && activeTab === "settings" && <div className={styles.salesNotice}>
        <div><strong>{isStoreOpen ? "La boutique accepte les commandes" : "Les ventes sont en pause"}</strong>
          <p>{isStoreOpen ? "La boutique est ouverte." : "La vitrine reste visible, sans achats."}</p></div>
        <button type="button" className={styles.button} onClick={handleToggleStoreOpen} aria-pressed={!isStoreOpen}>
          {isStoreOpen ? "Mettre en pause" : "Rouvrir les ventes"}
        </button>
      </div>}
      {embedded && section === "withdraw" && <div className={styles.compactTools}>
        <button type="button" className={styles.primary} disabled={netEarningsUsd < 20} onClick={() => setShowPayoutModal(true)}>Demander un retrait</button>
      </div>}
      <div className={`${styles.container} ${styles.tabPanel}`}>
        {/* TAB 1: ANALYTICS & REVENUE */}
        {!embedded && activeTab === 'analytics' && (
          <div className="space-y-6">
            {/* Vue d'ensemble : chiffres et courbes issus de la base */}
            <SellerOverview role="vendor" />

            {/* Withdraw Funds Box */}
            <div className={`${styles.panel} flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3`}>
              <div className="space-y-1 text-center md:text-left">
                <h3 className="text-lg font-bold text-white flex items-center justify-center md:justify-start gap-2">
                  <Smartphone className="w-5 h-5 text-[#D69E25]" />
                  <span>Demander un retrait</span>
                </h3>
                <p className="text-xs text-slate-300">
                  Retirez vos fonds directement sur votre compte Mobile Money local ou portefeuille USDT dès $20 USD.
                </p>
              </div>

              <button
                disabled={netEarningsUsd<20} onClick={() => setShowPayoutModal(true)}
                className="px-6 py-3.5 bg-[#D69E25] text-[#021231] font-black text-xs rounded-xl hover:bg-amber-400 transition shadow-lg shrink-0 flex items-center gap-2"
              >
                <ArrowUpRight className="w-4 h-4" />
                <span>Demander un retrait</span>
              </button>
            </div>

            {/* Payout History */}
            <div className={`${styles.panel} space-y-3`}>
              <h3 className="font-bold text-sm text-white flex items-center gap-2">
                <Clock className="w-4 h-4 text-[#D69E25]" />
                <span>Historique des retraits</span>
              </h3>

              {payoutRequests.length === 0 ? (
                <p className="text-xs text-slate-400 italic">Aucune demande de retrait effectuée pour le moment.</p>
              ) : (
                <div className={styles.tableWrap}>
                  <table className={styles.table} role="table" aria-label="Historique des retraits">
                    <thead role="rowgroup">
                      <tr role="row">
                        {["Date", "Montant USD", "Montant FCFA", "Mode", "Statut"].map((label) => <th key={label} role="columnheader" scope="col">{label}</th>)}
                      </tr>
                    </thead>
                    <tbody role="rowgroup">
                      {payoutRequests.map((payout) => (
                        <tr key={payout.id} role="row">
                          <td role="cell" data-label="Date">{payout.requestedAt}</td>
                          <td role="cell" data-label="Montant USD" className={styles.amount}>{payout.amountUsd} USD</td>
                          <td role="cell" data-label="Montant FCFA" className={styles.amount}>{payout.amountFcfa.toLocaleString("fr-FR")} FCFA</td>
                          <td role="cell" data-label="Mode">{payout.payoutMethod}</td>
                          <td role="cell" data-label="Statut"><span className={styles.status} data-published={payout.status === "Payé"}>{payout.status}</span></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        )}

        {/* TAB 2: PRODUCTS CATALOG */}
        {activeTab === "products" && (
          <section className="space-y-4" aria-labelledby="vendor-products-heading">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <h2 id="vendor-products-heading" className={styles.sectionTitle}>Produits de la boutique</h2>
                <p className={styles.sectionSub}>Retrouvez vos fiches, leurs statistiques et leur état de publication.</p>
              </div>
              <button type="button" onClick={handleOpenAddProduct} className={styles.primary}><Plus size={15} aria-hidden="true" /> Ajouter un produit</button>
            </div>
            <div className={styles.filters}>
              <div className={styles.filterRow}>
                <label className={styles.search}>
                  <Search size={16} aria-hidden="true" />
                  <span className="sr-only">Rechercher un produit</span>
                  <input type="search" value={productQuery} onChange={(event) => setProductQuery(event.target.value)} placeholder="Titre, description ou catégorie…" />
                </label>
                {productCategories.length > 1 && (
                  <select value={productCategory} onChange={(event) => setProductCategory(event.target.value)} className={styles.categorySelect} aria-label="Catégorie de produit">
                    <option value="">Toutes les catégories</option>
                    {productCategories.map((category) => <option key={category} value={category}>{category}</option>)}
                  </select>
                )}
                <div className={styles.filterChips} role="group" aria-label="État de publication">
                  {[
                    { id: "all" as const, label: "Tous" },
                    { id: "published" as const, label: "En ligne" },
                    { id: "draft" as const, label: "Brouillons" },
                  ].map(({ id, label }) => (
                    <button key={id} type="button" onClick={() => setProductStatus(id)} aria-pressed={productStatus === id}>{label}</button>
                  ))}
                </div>
              </div>
              <div className={styles.bulkBar}>
                <span aria-live="polite">
                  {filteredStoreProducts.length} résultat{filteredStoreProducts.length !== 1 ? "s" : ""}
                  {selectedProducts.length > 0 ? ` · ${selectedProducts.length} sélectionné${selectedProducts.length !== 1 ? "s" : ""}` : ""}
                </span>
                <div className={styles.bulkActions}>
                  {filteredStoreProducts.length > 0 && (
                    <button type="button" className={styles.button} onClick={() => setSelectedProducts(filteredStoreProducts.map((product) => product.id))}>
                      Sélectionner les résultats
                    </button>
                  )}
                  {selectedProducts.length > 0 && (
                    <>
                      <button type="button" className={styles.button} onClick={() => bulkSetPublished(true)}>Publier</button>
                      <button type="button" className={styles.button} onClick={() => bulkSetPublished(false)}>Masquer</button>
                      <button type="button" className={styles.button} onClick={() => setSelectedProducts([])}>Annuler la sélection</button>
                    </>
                  )}
                </div>
              </div>
            </div>
            {filteredStoreProducts.length === 0 ? (
              <div className={styles.empty}>
                <FortiaArtwork label="Produits numériques" kind="product" className={styles.emptyArtwork} />
                <h3>{storeProducts.length === 0 ? "Votre boutique n’a pas encore de produit" : "Aucun produit ne correspond"}</h3>
                <p>{storeProducts.length === 0 ? "Ajoutez une fiche pour préparer sa publication." : "Changez le mot-clé, la catégorie ou l’état de publication."}</p>
                <button type="button" className={styles.button} onClick={storeProducts.length === 0 ? handleOpenAddProduct : () => { setProductQuery(""); setProductStatus("all"); setProductCategory(""); }}>
                  {storeProducts.length === 0 ? "Ajouter mon premier produit" : "Réinitialiser les filtres"}
                </button>
              </div>
            ) : (
              <div className={styles.productGrid}>
                {filteredStoreProducts.map((product) => (
                  <article key={product.id} className={styles.productRow}>
                    <div className={styles.productArt}>
                      <ContentCover src={product.image || product.bannerImage} kind="product" label={product.typeLabel || product.title} slug={product.type} format={product.fileFormat || product.type} className={styles.productCover} />
                    </div>
                    <div className={styles.productBody}>
                      <span className={styles.status} data-published={product.isPublished}>{product.isPublished ? "En ligne" : "Brouillon"}</span>
                      <div className={styles.productTitle}>
                        <input
                          type="checkbox"
                          checked={selectedProducts.includes(product.id)}
                          onChange={() => toggleProductSelection(product.id)}
                          aria-label={`Sélectionner ${product.title}`}
                        />
                        <h3>{product.title}</h3>
                      </div>
                      <p className={styles.productMeta}>{product.typeLabel && <span>{product.typeLabel} ·</span>} <strong>{product.price != null && Number.isFinite(Number(product.price)) && Number(product.price) >= 0 ? formatDisplayPrice(Number(product.price), money) : "Prix non renseigné"}</strong></p>
                      {productNet&&Number.isSafeInteger(productNet[product.id])&&<p className={styles.productMeta}>Net des ventes réelles identifiées · <strong>{formatDisplayUsd(productNet[product.id]/100,money)}</strong></p>}
                      {typeof product.salesCount === "number" && (
                        <p className={styles.productMeta}>{product.salesCount} vente{product.salesCount !== 1 ? "s" : ""}</p>
                      )}
                    </div>
                    <div className={styles.productTools}>
                      <button type="button" onClick={() => setAnalyticsProductId(product.id)} className={styles.iconButton} title="Statistiques" aria-label={`Statistiques de ${product.title}`}><TrendingUp size={15} aria-hidden="true" /></button>
                      <button type="button" onClick={() => handleTogglePublish(product)} className={styles.button} aria-label={`${product.isPublished ? "Masquer" : "Publier"} ${product.title}`}>
                        {product.isPublished ? <EyeOff size={14} aria-hidden="true" /> : <Eye size={14} aria-hidden="true" />} {product.isPublished ? "Masquer" : "Publier"}
                      </button>
                      <button type="button" onClick={() => handleOpenEditProduct(product)} className={styles.iconButton} title="Modifier" aria-label={`Modifier ${product.title}`}><Edit size={15} aria-hidden="true" /></button>
                      <button type="button" onClick={() => onDeleteProduct(product.id)} className={styles.iconButton} data-destructive="true" title="Supprimer" aria-label={`Supprimer ${product.title}`}><Trash2 size={15} aria-hidden="true" /></button>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </section>
        )}
        {/* TAB 3: ORDERS */}
        {activeTab === "orders" && (
          <section className="space-y-4" aria-labelledby="vendor-orders-heading">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <h2 id="vendor-orders-heading" className={styles.sectionTitle}>Ventes et commandes</h2>
                <p className={styles.sectionSub}>Suivez les commandes et leur état de paiement.</p>
              </div>
              <div className={styles.productMeta}>
                <span className={styles.status} data-published="true">{storeOrders.filter((order) => order.status === "Payé").length} payée(s)</span>
                <strong>Total : {formatDisplayUsd(storeOrders.reduce((sum, order) => sum + (Number(order.amountUsd) || 0), 0), money)}</strong>
              </div>
            </div>
            <div className={styles.filters}>
              <div className={styles.filterRow}>
                <label className={styles.search}>
                  <Search size={16} aria-hidden="true" />
                  <span className="sr-only">Rechercher une commande</span>
                  <input type="search" value={orderQuery} onChange={(event) => setOrderQuery(event.target.value)} placeholder="N° de commande, client ou produit…" />
                </label>
                <div className={styles.filterChips} role="group" aria-label="Statut des commandes">
                  <button type="button" onClick={() => setOrderStatus("all")} aria-pressed={orderStatus === "all"}>Toutes</button>
                  {orderStatuses.map((status) => <button key={status} type="button" onClick={() => setOrderStatus(status)} aria-pressed={orderStatus === status}>{status}</button>)}
                </div>
              </div>
            </div>
            {filteredStoreOrders.length === 0 ? (
              <div className={styles.empty}>
                <FortiaArtwork label="Commandes" kind="product" className={styles.emptyArtwork} />
                <h3>Aucune commande à afficher</h3>
                <p>{storeOrders.length ? "Modifiez la recherche ou le statut pour retrouver vos commandes." : "Vos ventes apparaîtront ici après le premier achat."}</p>
                {storeOrders.length > 0 && <button type="button" className={styles.button} onClick={() => { setOrderQuery(""); setOrderStatus("all"); }}>Réinitialiser les filtres</button>}
              </div>
            ) : (
              <div className={styles.tableWrap}>
                <table className={styles.table} role="table" aria-label="Commandes de la boutique">
                  <thead role="rowgroup">
                    <tr role="row">
                      {["N°", "Client", "Produit", "Montant", "Votre gain", "Paiement", "Date", "Statut"].map((label) => <th key={label} role="columnheader" scope="col">{label}</th>)}
                    </tr>
                  </thead>
                  <tbody role="rowgroup">
                    {filteredStoreOrders.map((order) => {
                      const created = (order as { createdAt?: string }).createdAt;
                      const date = created ? new Date(created) : null;
                      return (
                        <tr key={order.id} role="row">
                          <td role="cell" data-label="N°" className={styles.num}><strong>{order.orderNumber}</strong></td>
                          <td role="cell" data-label="Client" data-wide="true">
                            <strong>{order.buyerName}</strong><p className={styles.tableSecondary}>{order.buyerEmail}</p>
                          </td>
                          <td role="cell" data-label="Produit" data-wide="true">{order.productTitle}</td>
                          <td role="cell" data-label="Montant" className={styles.amount}>{formatDisplayUsd(Number(order.amountUsd), money)}</td>
                          <td role="cell" data-label="Votre gain" className={styles.amount}>{formatDisplayUsd(Number(order.vendorEarningsUsd), money)}</td>
                          <td role="cell" data-label="Paiement">{order.paymentGateway}</td>
                          <td role="cell" data-label="Date">{date && Number.isFinite(date.getTime()) ? date.toLocaleDateString("fr-FR") : "—"}</td>
                          <td role="cell" data-label="Statut"><span className={styles.status} data-published={order.status === "Payé"}>{order.status}</span></td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        )}
        {/* TAB 4: STORE SETTINGS */}
        {activeTab === 'settings' && (
          <div className={`${styles.panel} space-y-5 max-w-3xl`}>
            <div>
              <h2 className={styles.sectionTitle}>Paramètres de la boutique</h2>
              <p className={styles.sectionSub}>Modifiez les informations publiques de votre boutique FORTIA HUB.</p>
            </div>

            <form onSubmit={handleSaveStoreSettings} className="space-y-4">
              <div>
                <label htmlFor="vendor-store-name" className="text-xs text-slate-300 block mb-1">Nom de la boutique *</label>
                <input
                  type="text"
                  required
                  id="vendor-store-name"
                  value={editStoreName}
                  onChange={(e) => setEditStoreName(e.target.value)}
                  className="w-full bg-[#021231] border border-slate-700 text-xs rounded-xl p-3 text-white focus:outline-none focus:border-[#D69E25]"
                />
              </div>

              {/* 📸 Upload Logo & Bannière depuis l'appareil → stocké sur FORTIA HUB */}
              <StoreImageUploader
                logo={editStoreLogo}
                banner={editStoreBanner}
                onLogoChange={setEditStoreLogo}
                onBannerChange={setEditStoreBanner}
                storeId={store.id}
              />

              <div>
                <label htmlFor="vendor-store-description" className="text-xs text-slate-300 block mb-1">Description de la boutique</label>
                <textarea
                  rows={3}
                  id="vendor-store-description"
                  value={editStoreDesc}
                  onChange={(e) => setEditStoreDesc(e.target.value)}
                  className="w-full bg-[#021231] border border-slate-700 text-xs rounded-xl p-3 text-white focus:outline-none focus:border-[#D69E25]"
                />
              </div>

              <div className="pt-4 border-t border-slate-800 space-y-3">
                <h3 className="font-bold text-sm text-white">Informations de Paiement & Retraits</h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="vendor-store-payout-method" className="text-xs text-slate-300 block mb-1">Méthode de retrait préférée</label>
                    <select
                      id="vendor-store-payout-method"
                      value={editStorePayoutMethod}
                      onChange={(e) => setEditStorePayoutMethod(e.target.value as any)}
                      className="w-full bg-[#021231] border border-slate-700 text-xs rounded-xl p-3 text-white focus:outline-none focus:border-[#D69E25]"
                    >
                      <option value="mobile_money">Mobile Money (Wave / OM)</option>
                      <option value="paypal">PayPal</option>
                      <option value="crypto">Crypto USDT (TRC20)</option>
                      <option value="bank_transfer">Virement Bancaire RIB</option>
                    </select>
                  </div>

                  <div>
                    <label htmlFor="vendor-store-payout-number" className="text-xs text-slate-300 block mb-1">Numéro ou adresse de retrait</label>
                    <input
                      type="text"
                      id="vendor-store-payout-number"
                      value={editStorePayoutNumber}
                      onChange={(e) => setEditStorePayoutNumber(e.target.value)}
                      placeholder="+221 77 000 00 00"
                      className="w-full bg-[#021231] border border-slate-700 text-xs rounded-xl p-3 text-white focus:outline-none focus:border-[#D69E25]"
                    />
                  </div>
                </div>
              </div>

              <button
                type="submit"
                className="w-full py-3.5 bg-[#D69E25] text-[#021231] font-black text-xs rounded-xl hover:bg-amber-400 transition shadow-lg"
              >
                Enregistrer les Modifications de la Boutique
              </button>
            </form>
          </div>
        )}

      </div>

      {/* Modal Add / Edit Product */}
      {showAddProductModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm">
          <div className="bg-[#011D46] border border-[#D69E25]/50 rounded-2xl max-w-xl w-full p-6 text-white space-y-4 shadow-2xl relative max-h-[92vh] overflow-y-auto">
            <button onClick={() => setShowAddProductModal(false)} className="absolute top-4 right-4 text-slate-400 hover:text-white text-lg font-bold">✕</button>
            
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <h3 className="font-bold text-base text-white flex items-center gap-2">
                <ShoppingBag className="w-5 h-5 text-[#D69E25]" />
                <span>{editingProduct ? 'Modifier le Produit' : 'Créer & Publier un Produit Numérique'}</span>
              </h3>
            </div>

            {/* Stepper Header Tabs */}
            <div className="grid grid-cols-2 gap-2 bg-[#021231] p-1.5 rounded-xl border border-slate-700/80 text-xs">
              <button
                type="button"
                onClick={() => setModalStep(1)}
                className={`py-2 px-3 rounded-lg font-bold transition flex items-center justify-center gap-2 ${
                  modalStep === 1 
                    ? 'bg-[#D69E25] text-[#021231] shadow' 
                    : 'text-slate-300 hover:bg-slate-800'
                }`}
              >
                <span className="w-4 h-4 rounded-full bg-black/20 text-[10px] flex items-center justify-center">1</span>
                <span>Infos, Prix & Visuels</span>
              </button>

              <button
                type="button"
                onClick={() => setModalStep(2)}
                className={`py-2 px-3 rounded-lg font-bold transition flex items-center justify-center gap-2 ${
                  modalStep === 2 
                    ? 'bg-[#D69E25] text-[#021231] shadow' 
                    : 'text-slate-300 hover:bg-slate-800'
                }`}
              >
                <span className="w-4 h-4 rounded-full bg-black/20 text-[10px] flex items-center justify-center">2</span>
                <span>Importation Fichiers (PDF, Vidéo...)</span>
              </button>
            </div>

            <form onSubmit={handleSaveProduct} className="space-y-4">
              
              {/* STEP 1: INFOS, PRIX, VISUELS & RESTRUCTURATION */}
              <progress aria-label="Progression du produit" className="w-full h-1 accent-amber-400" max={2} value={modalStep}/>
              {modalStep === 1 && (
                <div className="space-y-4">
                  
                  {/* Titre Produit + Améliorer */}
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="text-xs text-slate-300 font-bold">Nom / Titre du Produit *</label>
                      <button
                        type="button"
                        onClick={handleEnhanceTitle}
                        className="px-2.5 py-1 bg-gradient-to-r from-amber-500/20 to-yellow-500/20 text-[#D69E25] hover:from-amber-500 hover:to-yellow-500 hover:text-[#021231] rounded-lg text-[11px] font-extrabold transition flex items-center gap-1 border border-[#D69E25]/40 shadow-sm"
                        title="Cliquez pour générer ou optimiser le titre avec l'IA (cliquable plusieurs fois)"
                      >
                        <span>Améliorer avec l'IA</span>
                      </button>
                    </div>
                    <input
                      type="text"
                      required
                      value={prodTitle}
                      onChange={(e) => setProdTitle(e.target.value)}
                      className="w-full bg-[#021231] border border-slate-700 text-xs rounded-xl p-2.5 text-white focus:outline-none focus:border-[#D69E25]"
                      placeholder="Ex: Masterclass E-Commerce Africa & Stratégie Ventes"
                    />
                  </div>

                  {/* Catégorie & Prix */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="text-xs text-slate-300 block mb-1 font-bold">Catégorie</label>
                      <CategorySelect
                        value={prodCategory}
                        labelValue={prodCategoryLabel}
                        categories={categoryOptions}
                        onChange={selectCategory}
                        className="w-full bg-[#021231] border border-slate-700 text-xs rounded-xl p-2.5 text-white"
                        inputClassName="w-full mt-2 bg-[#021231] border border-slate-700 text-xs rounded-xl p-2.5 text-white"
                        customPlaceholder="Nom de votre catégorie"
                      />
                    </div>

                    <div>
                      <label className="text-xs text-slate-300 block mb-1 font-bold">Prix ($ USD) *</label>
                      <input
                        type="number"
                        required
                        min="1"
                        value={prodPrice}
                        onChange={(e) => setProdPrice(Number(e.target.value))}
                        className="w-full bg-[#021231] border border-slate-700 text-xs rounded-xl p-2.5 text-white"
                      />
                      <span className="text-[10px] text-amber-400 font-semibold block mt-1">
                        ≈ {usdToFcfa(prodPrice, money.rate).toLocaleString("fr-FR")} FCFA (Conversion automatique)
                      </span>
                    </div>
                  </div>

                  <div>
                    <label className="text-xs text-slate-300 block mb-1 font-bold">Format du Produit *</label>
                    <input
                      type="text"
                      value={prodFormat}
                      onChange={(e) => setProdFormat(e.target.value)}
                      className="w-full bg-[#021231] border border-slate-700 text-xs rounded-xl p-2.5 text-white"
                      placeholder="Ex: PDF + Lien Canva + Fichier MP4 HD"
                    />
                  </div>

                  {/* Import : image de couverture + galerie */}
                  <ProductImageUploader
                    coverImage={prodImage}
                    images={prodImages}
                    onCoverChange={setProdImage}
                    onImagesChange={setProdImages}
                    entityId={editingProduct?.id || `new-${Date.now()}`}
                  />

                  {/* Description + Améliorer */}
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="text-xs text-slate-300 font-bold">Description du Produit</label>
                      <button
                        type="button"
                        onClick={handleEnhanceDesc}
                        className="px-2.5 py-1 bg-gradient-to-r from-amber-500/20 to-yellow-500/20 text-[#D69E25] hover:from-amber-500 hover:to-yellow-500 hover:text-[#021231] rounded-lg text-[11px] font-extrabold transition flex items-center gap-1 border border-[#D69E25]/40 shadow-sm"
                        title="Optimiser la description avec l'IA"
                      >
                        <span>Améliorer</span>
                      </button>
                    </div>
                    <textarea
                      rows={3}
                      value={prodDesc}
                      onChange={(e) => setProdDesc(e.target.value)}
                      className="w-full bg-[#021231] border border-slate-700 text-xs rounded-xl p-2.5 text-white leading-relaxed"
                      placeholder="Décrivez précisément ce que le client obtiendra lors du téléchargement..."
                    />
                  </div>

                  {/* Avantages + Améliorer */}
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="text-xs text-slate-300 font-bold">Avantages & Éléments inclus (1 par ligne)</label>
                      <button
                        type="button"
                        onClick={handleEnhanceFeatures}
                        className="px-2.5 py-1 bg-gradient-to-r from-amber-500/20 to-yellow-500/20 text-[#D69E25] hover:from-amber-500 hover:to-yellow-500 hover:text-[#021231] rounded-lg text-[11px] font-extrabold transition flex items-center gap-1 border border-[#D69E25]/40 shadow-sm"
                        title="Formater et enrichir les avantages avec l'IA"
                      >
                        <span>Améliorer</span>
                      </button>
                    </div>
                    <textarea
                      rows={3}
                      value={prodFeaturesStr}
                      onChange={(e) => setProdFeaturesStr(e.target.value)}
                      className="w-full bg-[#021231] border border-slate-700 text-xs rounded-xl p-2.5 text-white font-mono"
                    />
                  </div>

                  <div className="flex items-center gap-2 pt-1">
                    <input
                      type="checkbox"
                      id="prodIsPublished"
                      checked={prodIsPublished}
                      onChange={(e) => setProdIsPublished(e.target.checked)}
                      className="w-4 h-4 rounded border-slate-700 text-[#D69E25]"
                    />
                    <label htmlFor="prodIsPublished" className="text-xs text-slate-300 font-semibold cursor-pointer">
                      Publier immédiatement sur ma boutique & sur FORTIA HUB Marketplace
                    </label>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      if (!prodTitle) {
                        alert('Veuillez spécifier le titre du produit avant de continuer.');
                        return;
                      }
                      setModalStep(2);
                    }}
                    className="w-full py-3 bg-[#D69E25] text-[#021231] font-black text-xs rounded-xl hover:bg-amber-400 transition shadow flex items-center justify-center gap-2"
                  >
                    <span>Continuer vers Étape 2 : Importation des Fichiers</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>

                </div>
              )}

              {/* STEP 2: IMPORTATION DES FICHIERS PRODUITS LIVRABLES */}
              {modalStep === 2 && (
                <div className="space-y-4">
                  <ProductDeliverableUploader
                    files={deliverableFiles}
                    downloadUrl={downloadUrl}
                    fileFormat={prodFormat}
                    onFilesChange={setDeliverableFiles}
                    onDownloadUrlChange={setDownloadUrl}
                    entityId={editingProduct?.id || `new-${Date.now()}`}
                  />

                  <div className="flex items-center gap-3 pt-2">
                    <button
                      type="button"
                      onClick={() => setModalStep(1)}
                      className="w-1/3 py-3 bg-slate-800 text-white font-bold text-xs rounded-xl hover:bg-slate-700 transition flex items-center justify-center gap-1.5"
                    >
                      <ArrowLeft className="w-4 h-4" />
                      <span>Précédent</span>
                    </button>
                    
                    <button
                      type="submit"
                      className="w-2/3 py-3 bg-[#D69E25] text-[#021231] font-black text-xs rounded-xl hover:bg-amber-400 transition shadow flex items-center justify-center gap-2"
                    >
                      <Check className="w-4 h-4" />
                      <span>{editingProduct ? 'Enregistrer les Modifications' : 'Publier le Produit avec Fichiers'}</span>
                    </button>
                  </div>
                </div>
              )}

            </form>
          </div>
        </div>
      )}

      {/* Modal Withdraw Funds Request */}
      {showPayoutModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm">
          <div className="bg-[#011D46] border border-[#D69E25]/50 rounded-2xl max-w-md w-full p-6 text-white space-y-4 shadow-2xl relative">
            <button onClick={() => setShowPayoutModal(false)} className="absolute top-4 right-4 text-slate-400 hover:text-white">✕</button>
            <h3 className="font-bold text-base text-white flex items-center gap-2">
              <DollarSign className="w-5 h-5 text-[#D69E25]" />
              <span>Demande de Retrait de Revenus Vendeur</span>
            </h3>

            <form onSubmit={handleSubmitPayoutRequest} className="space-y-3">
              <div>
                <label className="text-xs text-slate-300 block mb-1">Montant à retirer ($ USD) *</label>
                <input
                  type="number"
                  required
                  min="20"
                  max={netEarningsUsd} step="0.01"
                  value={payoutAmountUsd}
                  onChange={(e) => setPayoutAmountUsd(Number(e.target.value))}
                  className="w-full bg-[#021231] border border-slate-700 text-xs rounded-xl p-3 text-white font-bold"
                />
                <span className="text-[10px] text-amber-400 block mt-1 font-semibold">
                  ≈ {usdToFcfa(payoutAmountUsd, money.rate).toLocaleString("fr-FR")} FCFA (Solde max dispo: ${netEarningsUsd})
                </span>
              </div>

              <div>
                <label className="text-xs text-slate-300 block mb-1">Mode de Réception *</label>
                <select
                  value={payoutMethod}
                  onChange={(e) => setPayoutMethod(e.target.value as any)}
                  className="w-full bg-[#021231] border border-slate-700 text-xs rounded-xl p-2.5 text-white"
                >
                  <option value="wave">Wave Senegal (Instant)</option>
                  <option value="om">Orange Money (Instant)</option>
                  <option value="paypal">PayPal Email</option>
                  <option value="crypto">Crypto USDT TRC20</option>
                </select>
              </div>

              <div>
                <label className="text-xs text-slate-300 block mb-1">Numéro de Téléphone ou Wallet *</label>
                <input
                  type="text"
                  required
                  value={payoutAccountDetails}
                  onChange={(e) => setPayoutAccountDetails(e.target.value)}
                  className="w-full bg-[#021231] border border-slate-700 text-xs rounded-xl p-2.5 text-white"
                />
              </div>

              <button
                type="submit"
                className="w-full py-3 bg-[#D69E25] text-[#021231] font-black text-xs rounded-xl hover:bg-amber-400 transition shadow"
              >
                Confirmer la Demande de Retrait (${payoutAmountUsd})
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Popup de confirmation d'enregistrement de la boutique */}
      <SuccessConfirmationModal
        isOpen={showSuccess}
        onClose={() => setShowSuccess(false)}
        title="Boutique enregistrée !"
        message="Les paramètres de votre boutique (nom, logo, bannière, description et coordonnées de paiement) ont été enregistrés avec succès."
      />

      {/* ===== Règles de publication (vendeurs) — icônes vectorielles ===== */}
      {showRules && (
        <div className="fixed inset-0 z-[130] bg-black/70 backdrop-blur-sm flex items-center justify-center p-3">
          <div className="w-full max-w-md bg-[#021231] border border-[#D69E25]/40 rounded-2xl overflow-hidden">
            <div className="flex items-center justify-between px-4 py-3 bg-[#011D46] border-b border-[#D69E25]/25">
              <h3 className="flex items-center gap-2 text-sm font-black" style={{ color: "#F8FAFC" }}>
                <Info className="h-4 w-4 text-[#D69E25]" />
                Règles de publication — vendeurs
              </h3>
              <button
                onClick={() => setShowRules(false)}
                className="p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-white/10 transition"
                aria-label="Fermer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 space-y-2.5 text-[11px] leading-relaxed text-slate-300">
              {[
                {
                  icon: BadgeCheck,
                  title: "Produit authentique",
                  text: "Vous détenez les droits sur le produit vendu (aucune copie d'un autre vendeur).",
                },
                {
                  icon: Copyright,
                  title: "Droits d'auteur",
                  text: "Images, textes, modèles et fichiers doivent être libres de droits ou créés par vous.",
                },
                {
                  icon: FileCheck,
                  title: "Fichiers livrables réels",
                  text: "Tout ce que vous annoncez doit exister et être téléchargeable par l'acheteur.",
                },
                {
                  icon: ShieldCheck,
                  title: "Aucune fausse promesse",
                  text: "Pas de gains garantis, de fausses certifications ou d'usurpation d'identité.",
                },
              ].map((rule) => (
                <div key={rule.title} className="flex items-start gap-2">
                  <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-[#D69E25]/15 text-[#D69E25]">
                    <rule.icon className="h-3.5 w-3.5" />
                  </span>
                  <p>
                    <strong className="text-white">{rule.title}</strong> — {rule.text}
                  </p>
                </div>
              ))}
              <div className="flex items-start gap-2 rounded-lg border border-red-500/30 bg-red-500/10 p-2 text-red-200">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <p>
                  En cas de non-respect : <strong>suspension immédiate du produit</strong>,{" "}
                  <strong>fonds gelés</strong>, motif affiché sur votre espace et possibilité de{" "}
                  <strong>demander un examen</strong>.
                </p>
              </div>
            </div>
            <div className="px-4 pb-4">
              <button
                onClick={() => setShowRules(false)}
                className="w-full py-2.5 rounded-xl bg-[#D69E25] text-[#021231] text-xs font-black hover:bg-amber-400 transition"
              >
                J'ai compris
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
};
