export interface AppUser {
  uid: string;
  email: string | null;
  phone?: string | null;
  displayName: string | null;
  emailVerified: boolean;
  photoURL: string | null;
}
