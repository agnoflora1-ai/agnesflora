import { Alert, Platform, Share } from "react-native";
import * as FileSystem from "expo-file-system";

let cachedDirectoryUri: string | null = null;

/**
 * Save a file downloaded to the app cache into a user-visible device folder
 * (e.g. Downloads) on Android using Storage Access Framework, with zero extra
 * native dependencies. Falls back to the native share sheet on iOS.
 */
export async function saveExportedFileToDevice(
  localUri: string,
  filename: string,
  mimeType: string
): Promise<boolean> {
  if (Platform.OS === "android" && FileSystem.StorageAccessFramework) {
    try {
      const baseName = filename.replace(/\.[^.]+$/, "");
      let dirUri = cachedDirectoryUri;

      if (!dirUri) {
        const perm =
          await FileSystem.StorageAccessFramework.requestDirectoryPermissionsAsync();
        if (!perm.granted) {
          Alert.alert(
            "Save Cancelled",
            "Choose a folder such as Downloads to save the exported file."
          );
          return false;
        }
        dirUri = perm.directoryUri;
        cachedDirectoryUri = dirUri;
      }

      const b64 = await FileSystem.readAsStringAsync(localUri, {
        encoding: FileSystem.EncodingType.Base64,
      });

      let destUri: string;
      try {
        destUri = await FileSystem.StorageAccessFramework.createFileAsync(
          dirUri,
          baseName,
          mimeType
        );
      } catch {
        // Cached permission may have been revoked — re-prompt once cleanly
        const perm =
          await FileSystem.StorageAccessFramework.requestDirectoryPermissionsAsync();
        if (!perm.granted) {
          cachedDirectoryUri = null;
          return false;
        }
        cachedDirectoryUri = perm.directoryUri;
        destUri = await FileSystem.StorageAccessFramework.createFileAsync(
          perm.directoryUri,
          baseName,
          mimeType
        );
      }

      await FileSystem.writeAsStringAsync(destUri, b64, {
        encoding: FileSystem.EncodingType.Base64,
      });

      Alert.alert(
        "File Saved",
        `"${filename}" has been saved to your selected folder. Open your Files / Downloads app to view or print it.`
      );
      return true;
    } catch (err) {
      Alert.alert(
        "Save Failed",
        err instanceof Error ? err.message : "Could not save file to device storage."
      );
      return false;
    }
  }

  // iOS supports sharing local file URLs directly via Share.share
  try {
    await Share.share({
      title: filename,
      url: localUri,
    });
    return true;
  } catch (err) {
    Alert.alert("Share Failed", err instanceof Error ? err.message : "Could not share file.");
    return false;
  }
}
