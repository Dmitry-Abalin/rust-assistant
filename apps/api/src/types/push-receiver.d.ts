declare module '@liamcottle/push-receiver/src/android/fcm' {
  export interface FcmCredentials {
    gcm: {
      androidId: string | number;
      securityToken: string | number;
    };
    fcm: {
      token: string;
    };
  }

  export function register(
    apiKey: string,
    projectId: string,
    gcmSenderId: string,
    gmsAppId: string,
    androidPackageName: string,
    androidPackageCert: string,
  ): Promise<FcmCredentials>;
}
