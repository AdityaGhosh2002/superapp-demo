# R8 rules for the demo app.
#
# Lynx ships its own rules in its AAR (kept classes for every LynxModule
# subclass and every @LynxMethod method, which Lynx finds by reflection), so
# the native modules in this app need nothing here. Fresco and OkHttp also
# ship their own.

# Native modules are registered by class in DemoApplication and created by
# Lynx through the (Context, Object) constructor. Lynx's rules keep LynxModule
# subclasses already; this line states the dependency where it is easy to see.
-keep class com.superapp.demo.SuperApp*Module { <init>(android.content.Context, java.lang.Object); }

# Readable stack traces from release builds (map them with mapping.txt).
-keepattributes SourceFile,LineNumberTable
-renamesourcefileattribute SourceFile

# Lynx refers to optional add-ons this app does not include: the markdown
# element and Gson. The debug build lacks them too and runs fine, so these
# code paths are never taken; R8 only needs to know they are missing on purpose.
-dontwarn com.google.gson.Gson
-dontwarn com.google.gson.JsonSyntaxException
-dontwarn com.lynx.markdown.**

# Lynx's native libraries call back into its Java classes through JNI by
# name (for example com.lynx.base.log.LynxLog.log, which lynx-base ships no
# rule for). R8 cannot see those calls, and renaming one aborts the app at
# start-up ("JNI DETECTED ERROR ... mid == null"), as the first release test
# showed. Lynx is kept whole; R8 still shrinks the app, OkHttp and Fresco.
-keep class com.lynx.** { *; }
-keep interface com.lynx.** { *; }
-keepclasseswithmembernames,includedescriptorclasses class * {
    native <methods>;
}
