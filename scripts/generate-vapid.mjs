import webpush from "web-push";

const keys = webpush.generateVAPIDKeys();
console.log("Put the public key in data/push-public.json (it is safe to commit).");
console.log("Put the private key in the GitHub secret VAPID_PRIVATE_KEY. Do not commit it.");
console.log("");
console.log(`VAPID_PUBLIC_KEY=${keys.publicKey}`);
console.log(`VAPID_PRIVATE_KEY=${keys.privateKey}`);
