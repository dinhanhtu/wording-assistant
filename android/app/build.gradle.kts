plugins {
    id("com.android.application")
}

// Signing settings come from the environment so no secret lives in the repo; without them release builds are unsigned.
val keystorePath: String? = System.getenv("WORDING_KEYSTORE")

android {
    namespace = "us.ninosh.wording"
    compileSdk = 36
    buildToolsVersion = "36.0.0"

    defaultConfig {
        applicationId = "us.ninosh.wording"
        minSdk = 26
        targetSdk = 36
        versionCode = 3
        versionName = "0.3"
    }

    signingConfigs {
        if (keystorePath != null) {
            create("upload") {
                storeFile = file(keystorePath)
                storePassword = System.getenv("WORDING_STORE_PASS")
                keyAlias = System.getenv("WORDING_KEY_ALIAS")
                keyPassword = System.getenv("WORDING_KEY_PASS")
            }
        }
    }

    buildTypes {
        release {
            if (keystorePath != null) signingConfig = signingConfigs.getByName("upload")
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}

dependencies {
    testImplementation("junit:junit:4.13.2")
    testImplementation("org.json:json:20240303") // the real org.json: the android.jar one is a stub that throws in unit tests
}
