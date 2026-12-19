package com.reelo.service;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import javax.net.ssl.SSLContext;
import javax.net.ssl.TrustManager;
import javax.net.ssl.TrustManagerFactory;
import javax.net.ssl.X509TrustManager;
import java.security.KeyStore;
import java.security.cert.CertificateException;
import java.security.cert.X509Certificate;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;

/**
 * A shared TLS context that trusts the JVM's bundled CAs PLUS the operating
 * system's trust store (macOS Keychain / Windows root store). This matters on
 * corporate networks that do TLS interception (e.g. Zscaler): the proxy's root
 * CA lives in the OS store, which `curl` trusts, but the Homebrew JVM's `cacerts`
 * does not — so every server-side HTTPS call (stock search, media download,
 * Anthropic) fails with "PKIX path building failed". Trusting the OS store here,
 * in code, fixes it regardless of how the app was launched (no `-Djavax.net.ssl`
 * flags needed).
 */
public final class SystemTls {

    private static final Logger log = LoggerFactory.getLogger(SystemTls.class);
    private static volatile SSLContext cached;

    private SystemTls() {
    }

    /** Build (once) an SSLContext whose trust = JVM cacerts ∪ OS trust store. */
    public static SSLContext sslContext() {
        if (cached != null) return cached;
        synchronized (SystemTls.class) {
            if (cached != null) return cached;
            try {
                List<X509TrustManager> delegates = new ArrayList<>();
                addTrustManager(delegates, null); // JVM default cacerts
                addOsStore(delegates, "KeychainStore"); // macOS
                addOsStore(delegates, "Windows-ROOT");  // Windows
                X509TrustManager merged = merge(delegates);
                SSLContext ctx = SSLContext.getInstance("TLS");
                ctx.init(null, new TrustManager[]{merged}, null);
                cached = ctx;
            } catch (Exception e) {
                log.warn("Could not build OS-trusting SSLContext, using default: {}", e.getMessage());
                try {
                    cached = SSLContext.getDefault();
                } catch (Exception ex) {
                    throw new IllegalStateException(ex);
                }
            }
            return cached;
        }
    }

    private static void addOsStore(List<X509TrustManager> out, String type) {
        try {
            KeyStore ks = KeyStore.getInstance(type);
            ks.load(null, null);
            addTrustManager(out, ks);
        } catch (Exception ignored) {
            // store type not available on this OS
        }
    }

    private static void addTrustManager(List<X509TrustManager> out, KeyStore ks) throws Exception {
        TrustManagerFactory tmf = TrustManagerFactory.getInstance(
                TrustManagerFactory.getDefaultAlgorithm());
        tmf.init(ks); // null = JVM default cacerts
        for (TrustManager tm : tmf.getTrustManagers()) {
            if (tm instanceof X509TrustManager x) out.add(x);
        }
    }

    /** Accept a chain if ANY delegate trust manager accepts it. */
    private static X509TrustManager merge(List<X509TrustManager> delegates) {
        return new X509TrustManager() {
            @Override
            public void checkClientTrusted(X509Certificate[] chain, String authType) throws CertificateException {
                CertificateException last = null;
                for (X509TrustManager tm : delegates) {
                    try {
                        tm.checkClientTrusted(chain, authType);
                        return;
                    } catch (CertificateException e) {
                        last = e;
                    }
                }
                throw last != null ? last : new CertificateException("No trust manager");
            }

            @Override
            public void checkServerTrusted(X509Certificate[] chain, String authType) throws CertificateException {
                CertificateException last = null;
                for (X509TrustManager tm : delegates) {
                    try {
                        tm.checkServerTrusted(chain, authType);
                        return;
                    } catch (CertificateException e) {
                        last = e;
                    }
                }
                throw last != null ? last : new CertificateException("No trust manager accepted the chain");
            }

            @Override
            public X509Certificate[] getAcceptedIssuers() {
                Set<X509Certificate> issuers = new LinkedHashSet<>();
                for (X509TrustManager tm : delegates) {
                    issuers.addAll(List.of(tm.getAcceptedIssuers()));
                }
                return issuers.toArray(new X509Certificate[0]);
            }
        };
    }
}
