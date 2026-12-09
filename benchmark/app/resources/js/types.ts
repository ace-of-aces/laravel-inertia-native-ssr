export interface User {
    id: number;
    name: string;
    email: string;
    role: string;
    team: string;
    avatarColor: string;
}

export interface NavigationItem {
    label: string;
    href: string;
    icon: string;
    badge?: number;
}

export interface Notification {
    id: number;
    kind: string;
    title: string;
    createdAt: string;
    read: boolean;
}

export interface SharedProps {
    name: string;
    auth: { user: User };
    navigation: NavigationItem[];
    notifications: Notification[];
    now: string;
    status: string | null;
    [key: string]: unknown;
}

export interface Product {
    id: number;
    name: string;
    sku: string;
    category: string;
    price: number;
    compareAtPrice: number | null;
    rating: number;
    reviewCount: number;
    stock: number;
    colors: string[];
    tags: string[];
    createdAt: string;
    featured: boolean;
}

export interface Order {
    id: number;
    number: string;
    customer: { name: string; email: string };
    items: { name: string; quantity: number; price: number }[];
    total: number;
    currency: string;
    status: 'paid' | 'pending' | 'shipped' | 'refunded' | 'cancelled';
    channel: string;
    country: string;
    createdAt: string;
}
