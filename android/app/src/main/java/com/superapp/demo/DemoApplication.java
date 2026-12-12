package com.superapp.demo;

import android.app.Application;

import com.facebook.drawee.backends.pipeline.Fresco;
import com.facebook.imagepipeline.core.ImagePipelineConfig;
import com.facebook.imagepipeline.memory.PoolConfig;
import com.facebook.imagepipeline.memory.PoolFactory;
import com.lynx.service.http.LynxHttpService;
import com.lynx.service.image.LynxImageService;
import com.lynx.service.log.LynxLogService;
import com.lynx.tasm.LynxEnv;
import com.lynx.tasm.service.LynxServiceCenter;

/** Starts the Lynx engine once, before any screen is created. */
public class DemoApplication extends Application {
    @Override
    public void onCreate() {
        super.onCreate();

        // Images are drawn through Fresco.
        PoolFactory pools = new PoolFactory(PoolConfig.newBuilder().build());
        Fresco.initialize(
                getApplicationContext(),
                ImagePipelineConfig.newBuilder(getApplicationContext())
                        .setPoolFactory(pools)
                        .build());

        // Services the engine looks up: images, logging, and JavaScript `fetch`.
        LynxServiceCenter.inst().registerService(LynxImageService.getInstance());
        LynxServiceCenter.inst().registerService(LynxLogService.INSTANCE);
        LynxServiceCenter.inst().registerService(LynxHttpService.INSTANCE);

        LynxEnv.inst().init(this, null, null, null);

        // Native modules lynx-superapp uses: storage on the device and whether
        // the device is online (to work offline), and the system Back button.
        LynxEnv.inst().registerModule(
                "SuperAppStorage", SuperAppStorageModule.class, getApplicationContext());
        LynxEnv.inst().registerModule(
                "SuperAppNetwork", SuperAppNetworkModule.class, getApplicationContext());
        LynxEnv.inst().registerModule(
                "SuperAppNavigation", SuperAppNavigationModule.class, null);
        // Checks the signature on the registry's mini-app list.
        LynxEnv.inst().registerModule(
                "SuperAppIntegrity", SuperAppIntegrityModule.class, getApplicationContext());
        // Fetches marked mini-apps ahead of time, so they open offline unopened.
        LynxEnv.inst().registerModule(
                "SuperAppBundles", SuperAppBundlesModule.class, null);
        // Encrypts the shared database with a key kept in the Android Keystore.
        LynxEnv.inst().registerModule(
                "SuperAppCrypto", SuperAppCryptoModule.class, null);
    }
}
