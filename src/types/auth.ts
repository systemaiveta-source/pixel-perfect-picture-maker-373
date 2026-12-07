export interface AppUser {
  uid: string;
  email: string | null;
  phone?: string | null;
  phoneVerified?: boolean;
  displayName: string | null;
  emailVerified: boolean;
  photoURL: string | null;
  accountType?: 'store' | 'customer';
}
