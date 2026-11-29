import java.util.Properties
import org.jetbrains.kotlin.gradle.dsl.JvmTarget

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
    id("rust")
}

val tauriProperties = Properties().apply {
    val propFile = file("tauri.properties")
    if (propFile.exists()) {
        propFile.inputStream().use { load(it) }
    }
}

// The release channel the build command names (build_tools/mobile/papeliz-mobile-tauri-command.mjs), which the web
// app's build reads too. Nightly installs beside Stable, with its own app ID and its own name on the phone; its version
// and versionCode come from the build command's Tauri settings. The Kotlin package stays com.papeliz.mobile in both.
val isPapelizAndroidNightlyBuild: Boolean = System.getenv("VITE_PAPELIZ_RELEASE_CHANNEL")?.trim() == "nightly"

// Stable's version name, such as "1.0.0 Beta": its numbers and the release's label, which the build command names. Only
// the version name people read carries the label; the versionCode, and the version the app reads and compares, stay
// numbers. A Nightly or dev build takes Tauri's own version name.
val papelizAndroidStableVersionName: String? =
    System.getenv("PAPELIZ_MOBILE_ANDROID_STABLE_VERSION_NAME")?.trim()?.takeIf { it.isNotEmpty() && !isPapelizAndroidNightlyBuild }

// The signing key's file, alias and passwords: the file PAPELIZ_MOBILE_ANDROID_RELEASE_SIGNING_PROPERTIES_FILE names.
// The build command names its channel's own file there (build_tools/mobile/papeliz-mobile-tauri-command.mjs): Stable's
// for Google Play's upload key, Nightly's for the Nightly key, each Git-ignored, from the template beside them. No other
// file is read, so a build never signs with another channel's key. Without one, the release build stays unsigned. The
// passwords are never printed.
val papelizAndroidReleaseSigningPropertiesFile: File? =
    System.getenv("PAPELIZ_MOBILE_ANDROID_RELEASE_SIGNING_PROPERTIES_FILE")?.trim()?.takeIf { it.isNotEmpty() }?.let { file(it) }
val papelizAndroidReleaseSigningProperties: Properties? =
    papelizAndroidReleaseSigningPropertiesFile?.takeIf { it.exists() }?.let { signingPropertiesFile ->
        Properties().apply { signingPropertiesFile.inputStream().use { load(it) } }
    }

fun readPapelizAndroidReleaseSigningProperty(signingPropertyName: String): String {
    val signingPropertyValue = papelizAndroidReleaseSigningProperties?.getProperty(signingPropertyName)?.trim().orEmpty()
    if (signingPropertyValue.isEmpty()) {
        throw GradleException("$signingPropertyName is empty in $papelizAndroidReleaseSigningPropertiesFile")
    }
    return signingPropertyValue
}

// A keystore path may start with ~/ for the home folder.
fun readPapelizAndroidReleaseKeystoreFile(): File {
    val releaseKeystoreFilePath = readPapelizAndroidReleaseSigningProperty("papelizAndroidReleaseKeystoreFile")
    val releaseKeystoreFile =
        if (releaseKeystoreFilePath.startsWith("~/")) File(System.getProperty("user.home"), releaseKeystoreFilePath.substring(2))
        else file(releaseKeystoreFilePath)
    if (!releaseKeystoreFile.isFile) {
        throw GradleException("No keystore at $releaseKeystoreFile (papelizAndroidReleaseKeystoreFile in $papelizAndroidReleaseSigningPropertiesFile)")
    }
    return releaseKeystoreFile
}

android {
    compileSdk = 37
    namespace = "com.papeliz.mobile"
    defaultConfig {
        manifestPlaceholders["usesCleartextTraffic"] = "false"
        manifestPlaceholders["papelizAndroidAppName"] = if (isPapelizAndroidNightlyBuild) "Papeliz Nightly" else "Papeliz"
        applicationId = if (isPapelizAndroidNightlyBuild) "com.papeliz.mobile.nightly" else "com.papeliz.mobile"
        minSdk = 24
        targetSdk = 37
        versionCode = tauriProperties.getProperty("tauri.android.versionCode", "1").toInt()
        versionName = papelizAndroidStableVersionName ?: tauriProperties.getProperty("tauri.android.versionName", "1.0")
    }
    signingConfigs {
        if (papelizAndroidReleaseSigningProperties != null) {
            create("papelizRelease") {
                storeFile = readPapelizAndroidReleaseKeystoreFile()
                storePassword = readPapelizAndroidReleaseSigningProperty("papelizAndroidReleaseKeystorePassword")
                keyAlias = readPapelizAndroidReleaseSigningProperty("papelizAndroidReleaseKeyAlias")
                keyPassword = readPapelizAndroidReleaseSigningProperty("papelizAndroidReleaseKeyPassword")
            }
        }
    }
    buildTypes {
        getByName("debug") {
            manifestPlaceholders["usesCleartextTraffic"] = "true"
            isDebuggable = true
            isJniDebuggable = true
            isMinifyEnabled = false
            packaging {
                jniLibs.keepDebugSymbols.add("*/arm64-v8a/*.so")
                jniLibs.keepDebugSymbols.add("*/armeabi-v7a/*.so")
                jniLibs.keepDebugSymbols.add("*/x86/*.so")
                jniLibs.keepDebugSymbols.add("*/x86_64/*.so")
            }
        }
        getByName("release") {
            if (papelizAndroidReleaseSigningProperties != null) {
                signingConfig = signingConfigs.getByName("papelizRelease")
            }
            optimization {
               enable = true
            }
            proguardFiles(
                *fileTree(".") {
                  include("**/*.pro")
                  exclude("build/**")
                }.files.toTypedArray()
            )
        }
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_1_8
        targetCompatibility = JavaVersion.VERSION_1_8
    }
    buildFeatures {
        buildConfig = true
    }
}

kotlin {
    compilerOptions {
        jvmTarget = JvmTarget.JVM_1_8
    }
}

rust {
    rootDirRel = "../../../"
}

dependencies {
    implementation("androidx.webkit:webkit:1.14.0")
    implementation("androidx.appcompat:appcompat:1.7.1")
    implementation("androidx.activity:activity-ktx:1.10.1")
    implementation("com.google.android.material:material:1.12.0")
    implementation("androidx.lifecycle:lifecycle-process:2.10.0")
    testImplementation("junit:junit:4.13.2")
    androidTestImplementation("androidx.test.ext:junit:1.1.4")
    androidTestImplementation("androidx.test.espresso:espresso-core:3.5.0")
}

apply(from = file("tauri.build.gradle.kts"))
