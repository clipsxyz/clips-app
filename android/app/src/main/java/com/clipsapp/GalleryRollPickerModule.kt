package com.clipsapp

import android.app.Activity
import android.content.Intent
import android.graphics.Bitmap
import android.media.MediaMetadataRetriever
import android.net.Uri
import android.os.Build
import android.provider.MediaStore
import android.util.Size
import android.webkit.MimeTypeMap
import com.facebook.react.bridge.ActivityEventListener
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.ReadableMap
import com.facebook.react.bridge.WritableArray
import com.facebook.react.bridge.WritableMap
import java.io.File
import java.io.FileOutputStream

/**
 * Opens the OEM Gallery / camera roll via ACTION_PICK (MediaStore),
 * not ACTION_GET_CONTENT (DocumentsUI Recents / Files).
 */
class GalleryRollPickerModule(private val reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext), ActivityEventListener {

    private var pickerPromise: Promise? = null

    init {
        reactContext.addActivityEventListener(this)
    }

    override fun getName(): String = NAME

    @ReactMethod
    fun open(options: ReadableMap, promise: Promise) {
        val activity = reactContext.currentActivity
        if (activity == null) {
            promise.reject("E_NO_ACTIVITY", "Activity doesn't exist")
            return
        }

        pickerPromise = promise
        val multiple = if (options.hasKey("multiple")) options.getBoolean("multiple") else true
        val mediaType = if (options.hasKey("mediaType")) options.getString("mediaType") else "any"

        val intent = buildGalleryIntent(activity, mediaType, multiple)
        try {
            activity.startActivityForResult(intent, REQUEST_CODE)
        } catch (error: Exception) {
            pickerPromise = null
            promise.reject("E_FAILED_TO_SHOW_PICKER", error)
        }
    }

    override fun onActivityResult(activity: Activity, requestCode: Int, resultCode: Int, data: Intent?) {
        if (requestCode != REQUEST_CODE) return
        val promise = pickerPromise ?: return
        pickerPromise = null

        if (resultCode != Activity.RESULT_OK || data == null) {
            promise.reject("E_PICKER_CANCELLED", "User cancelled")
            return
        }

        try {
            val uris = collectUris(data)
            val result = Arguments.createArray()
            for (uri in uris) {
                val copied = copyToCache(uri) ?: continue
                result.pushMap(copied)
            }
            promise.resolve(result)
        } catch (error: Exception) {
            promise.reject("E_NO_IMAGE_DATA_FOUND", error)
        }
    }

    override fun onNewIntent(intent: Intent) {}

    @ReactMethod
    fun copyUriToCache(uriString: String, promise: Promise) {
        try {
            val trimmed = uriString.trim()
            if (trimmed.isEmpty()) {
                promise.reject("E_COPY", "Empty URI")
                return
            }
            val uri = Uri.parse(trimmed)
            if (uri.scheme == "file" || trimmed.startsWith("/")) {
                val file = fileFromUri(trimmed)
                val map = Arguments.createMap()
                map.putString(
                    "uri",
                    if (trimmed.startsWith("file://")) trimmed else "file://${file.absolutePath}",
                )
                map.putDouble("fileSize", if (file.exists()) file.length().toDouble() else 0.0)
                promise.resolve(map)
                return
            }
            val copied = copyToCache(uri)
            if (copied == null) {
                promise.reject("E_COPY", "Could not copy URI")
                return
            }
            promise.resolve(copied)
        } catch (error: Exception) {
            promise.reject("E_COPY", error)
        }
    }

    @ReactMethod
    fun statUri(uriString: String, promise: Promise) {
        try {
            val map = Arguments.createMap()
            val trimmed = uriString.trim()
            if (trimmed.isEmpty()) {
                map.putBoolean("exists", false)
                map.putDouble("size", 0.0)
                promise.resolve(map)
                return
            }
            val uri = Uri.parse(trimmed)
            if (uri.scheme == "file" || uri.scheme.isNullOrEmpty() || trimmed.startsWith("/")) {
                val file = fileFromUri(trimmed)
                val exists = file.exists()
                map.putBoolean("exists", exists)
                map.putDouble("size", if (exists) file.length().toDouble() else 0.0)
                promise.resolve(map)
                return
            }
            reactContext.contentResolver.openAssetFileDescriptor(uri, "r")?.use { afd ->
                val length = afd.length
                map.putBoolean("exists", length >= 0)
                map.putDouble("size", if (length >= 0) length.toDouble() else 0.0)
            } ?: run {
                map.putBoolean("exists", false)
                map.putDouble("size", 0.0)
            }
            promise.resolve(map)
        } catch (error: Exception) {
            promise.reject("E_STAT", error)
        }
    }

    private fun fileFromUri(uriString: String): File {
        val trimmed = uriString.trim()
        if (trimmed.startsWith("file://")) {
            val path = Uri.parse(trimmed).path ?: trimmed.removePrefix("file://")
            return File(path)
        }
        return File(trimmed)
    }

    private fun buildGalleryIntent(activity: Activity, mediaType: String?, multiple: Boolean): Intent {
        val dataTypes = when (mediaType) {
            "photo" -> listOf(MediaStore.Images.Media.EXTERNAL_CONTENT_URI to "image/*")
            "video" -> listOf(MediaStore.Video.Media.EXTERNAL_CONTENT_URI to "video/*")
            else -> listOf(
                MediaStore.Files.getContentUri("external") to "*/*",
                MediaStore.Images.Media.EXTERNAL_CONTENT_URI to "*/*",
                MediaStore.Images.Media.EXTERNAL_CONTENT_URI to "image/*",
            )
        }
        val pm = activity.packageManager
        val packages = GALLERY_PACKAGES + listOf(null)
        for (pkg in packages) {
            for ((uri, mime) in dataTypes) {
                val intent = Intent(Intent.ACTION_PICK)
                intent.setDataAndType(uri, mime)
                if (mediaType != "photo" && mediaType != "video") {
                    intent.putExtra(Intent.EXTRA_MIME_TYPES, arrayOf("image/*", "video/*"))
                }
                intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, multiple)
                if (pkg != null) intent.setPackage(pkg)
                if (intent.resolveActivity(pm) != null) return intent
            }
        }
        return Intent(Intent.ACTION_PICK, MediaStore.Images.Media.EXTERNAL_CONTENT_URI).apply {
            type = "image/*"
            putExtra(Intent.EXTRA_ALLOW_MULTIPLE, multiple)
        }
    }

    private fun collectUris(data: Intent): List<Uri> {
        val uris = mutableListOf<Uri>()
        val clip = data.clipData
        if (clip != null) {
            for (i in 0 until clip.itemCount) {
                clip.getItemAt(i).uri?.let { uris.add(it) }
            }
        }
        if (uris.isEmpty()) {
            data.data?.let { uris.add(it) }
        }
        return uris
    }

    private fun copyToCache(uri: Uri): com.facebook.react.bridge.WritableMap? {
        val resolver = reactContext.contentResolver
        val mime = resolver.getType(uri) ?: guessMime(uri)
        val isVideo = mime.startsWith("video")
        val ext = MimeTypeMap.getSingleton().getExtensionFromMimeType(mime)
            ?: if (isVideo) "mp4" else "jpg"
        val outFile = File(reactContext.cacheDir, "gallery_${System.currentTimeMillis()}_$ext")
        resolver.openInputStream(uri)?.use { input ->
            FileOutputStream(outFile).use { output -> input.copyTo(output) }
        } ?: return null

        val map = Arguments.createMap()
        map.putString("uri", "file://${outFile.absolutePath}")
        map.putString("type", mime)
        map.putString("fileName", outFile.name)
        // Instant client validation: size + duration before JS compression/upload.
        map.putDouble("fileSize", outFile.length().toDouble())
        if (isVideo) {
            val durationSec = readVideoDurationSec(outFile.absolutePath)
            if (durationSec != null && durationSec > 0) {
                map.putDouble("duration", durationSec)
            }
        }
        return map
    }

    private fun readVideoDurationSec(path: String): Double? {
        val retriever = MediaMetadataRetriever()
        return try {
            retriever.setDataSource(path)
            val raw = retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION)
            val ms = raw?.toLongOrNull() ?: return null
            if (ms <= 0L) null else ms / 1000.0
        } catch (_: Exception) {
            null
        } finally {
            try {
                retriever.release()
            } catch (_: Exception) {
                /* ignore */
            }
        }
    }

    private fun guessMime(uri: Uri): String {
        val path = uri.toString().lowercase()
        return if (path.contains("video") || path.endsWith(".mp4") || path.endsWith(".mov")) {
            "video/mp4"
        } else {
            "image/jpeg"
        }
    }

    /**
     * Album list for the in-app "New post" roll picker.
     * Always includes a synthetic All album first (every folder).
     */
    @ReactMethod
    fun listAlbums(promise: Promise) {
        Thread {
            try {
                val buckets = LinkedHashMap<String, WritableMap>()
                collectBuckets(
                    MediaStore.Images.Media.EXTERNAL_CONTENT_URI,
                    MediaStore.Images.Media.BUCKET_ID,
                    MediaStore.Images.Media.BUCKET_DISPLAY_NAME,
                    buckets,
                )
                collectBuckets(
                    MediaStore.Video.Media.EXTERNAL_CONTENT_URI,
                    MediaStore.Video.Media.BUCKET_ID,
                    MediaStore.Video.Media.BUCKET_DISPLAY_NAME,
                    buckets,
                )
                val out: WritableArray = Arguments.createArray()
                val recents = Arguments.createMap()
                recents.putString("id", ALBUM_RECENTS)
                recents.putString("title", "All")
                out.pushMap(recents)
                for (entry in buckets.values) {
                    out.pushMap(entry)
                }
                promise.resolve(out)
            } catch (error: Exception) {
                promise.reject("E_ALBUMS", error)
            }
        }.start()
    }

    /**
     * Media rows for the in-app grid.
     * options: { albumId?: string, limit?: number, offset?: number, mediaType?: "any"|"image"|"video" }
     */
    @ReactMethod
    fun listMedia(options: ReadableMap, promise: Promise) {
        Thread {
            try {
                val albumId =
                    if (options.hasKey("albumId")) options.getString("albumId") else ALBUM_RECENTS
                val limit =
                    if (options.hasKey("limit")) options.getInt("limit").coerceIn(1, 400) else 120
                val offset =
                    if (options.hasKey("offset")) options.getInt("offset").coerceAtLeast(0) else 0
                val mediaType =
                    if (options.hasKey("mediaType")) options.getString("mediaType") else "any"
                // Fetch offset+limit from each collection, then merge. ColorOS stores some
                // screen-record DATE_ADDED values in milliseconds, so recency is normalized.
                val fetchCount = (offset + limit).coerceAtMost(MAX_MEDIA_WINDOW)
                val rows = ArrayList<MediaRow>()
                if (mediaType != "video") {
                    rows.addAll(queryImageRows(albumId, fetchCount))
                }
                if (mediaType != "image" && mediaType != "photo") {
                    rows.addAll(queryVideoRows(albumId, fetchCount))
                }
                rows.sortWith(compareByDescending<MediaRow> { it.recencySec }.thenByDescending { it.id })
                val page = if (offset >= rows.size) emptyList() else rows.drop(offset).take(limit)
                val out: WritableArray = Arguments.createArray()
                for (row in page) {
                    val map: WritableMap = Arguments.createMap()
                    map.putString("uri", row.uri.toString())
                    map.putString("type", row.mime)
                    map.putString("fileName", row.name)
                    map.putBoolean("isVideo", row.isVideo)
                    if (row.isVideo && row.durationSec > 0) {
                        map.putDouble("duration", row.durationSec)
                    }
                    val thumb = writeThumb(row.uri)
                    if (thumb != null) map.putString("thumbUri", thumb)
                    out.pushMap(map)
                }
                promise.resolve(out)
            } catch (error: Exception) {
                promise.reject("E_MEDIA", error)
            }
        }.start()
    }

    private data class MediaRow(
        val id: Long,
        val uri: Uri,
        val mime: String,
        val name: String,
        val isVideo: Boolean,
        val durationSec: Double,
        val recencySec: Long,
    )

    private fun collectBuckets(
        contentUri: Uri,
        bucketIdCol: String,
        bucketNameCol: String,
        into: LinkedHashMap<String, WritableMap>,
    ) {
        val projection = arrayOf(bucketIdCol, bucketNameCol)
        reactContext.contentResolver.query(
            contentUri,
            projection,
            null,
            null,
            null,
        )?.use { cursor ->
            val idIdx = cursor.getColumnIndex(bucketIdCol)
            val nameIdx = cursor.getColumnIndex(bucketNameCol)
            if (idIdx < 0 || nameIdx < 0) return
            while (cursor.moveToNext()) {
                val id = cursor.getString(idIdx) ?: continue
                if (into.containsKey(id)) continue
                val title = cursor.getString(nameIdx)?.trim().orEmpty().ifEmpty { "Album" }
                val map = Arguments.createMap()
                map.putString("id", id)
                map.putString("title", title)
                into[id] = map
            }
        }
    }

    private fun queryImageRows(albumId: String?, maxRows: Int): List<MediaRow> {
        val projection = arrayOf(
            MediaStore.Images.Media._ID,
            MediaStore.Images.Media.MIME_TYPE,
            MediaStore.Images.Media.DISPLAY_NAME,
            MediaStore.Images.Media.DATE_ADDED,
            MediaStore.Images.Media.DATE_MODIFIED,
            MediaStore.Images.Media.BUCKET_ID,
        )
        val selection: String?
        val args: Array<String>?
        if (isAllAlbums(albumId)) {
            selection = null
            args = null
        } else {
            selection = "${MediaStore.Images.Media.BUCKET_ID}=?"
            args = arrayOf(albumId!!)
        }
        val rows = ArrayList<MediaRow>()
        reactContext.contentResolver.query(
            MediaStore.Images.Media.EXTERNAL_CONTENT_URI,
            projection,
            selection,
            args,
            MEDIA_SORT,
        )?.use { cursor ->
            val idCol = cursor.getColumnIndexOrThrow(MediaStore.Images.Media._ID)
            val mimeCol = cursor.getColumnIndexOrThrow(MediaStore.Images.Media.MIME_TYPE)
            val nameCol = cursor.getColumnIndexOrThrow(MediaStore.Images.Media.DISPLAY_NAME)
            val addedCol = cursor.getColumnIndexOrThrow(MediaStore.Images.Media.DATE_ADDED)
            val modifiedCol = cursor.getColumnIndexOrThrow(MediaStore.Images.Media.DATE_MODIFIED)
            var count = 0
            while (cursor.moveToNext() && count < maxRows) {
                val id = cursor.getLong(idCol)
                rows.add(
                    MediaRow(
                        id = id,
                        uri = Uri.withAppendedPath(
                            MediaStore.Images.Media.EXTERNAL_CONTENT_URI,
                            id.toString(),
                        ),
                        mime = cursor.getString(mimeCol) ?: "image/jpeg",
                        name = cursor.getString(nameCol) ?: "photo.jpg",
                        isVideo = false,
                        durationSec = 0.0,
                        recencySec = recencySeconds(
                            cursor.getLong(addedCol),
                            cursor.getLong(modifiedCol),
                        ),
                    ),
                )
                count += 1
            }
        }
        return rows
    }

    private fun queryVideoRows(albumId: String?, maxRows: Int): List<MediaRow> {
        val projection = arrayOf(
            MediaStore.Video.Media._ID,
            MediaStore.Video.Media.MIME_TYPE,
            MediaStore.Video.Media.DISPLAY_NAME,
            MediaStore.Video.Media.DURATION,
            MediaStore.Video.Media.DATE_ADDED,
            MediaStore.Video.Media.DATE_MODIFIED,
            MediaStore.Video.Media.BUCKET_ID,
        )
        val selection: String?
        val args: Array<String>?
        if (isAllAlbums(albumId)) {
            selection = null
            args = null
        } else {
            selection = "${MediaStore.Video.Media.BUCKET_ID}=?"
            args = arrayOf(albumId!!)
        }
        val rows = ArrayList<MediaRow>()
        reactContext.contentResolver.query(
            MediaStore.Video.Media.EXTERNAL_CONTENT_URI,
            projection,
            selection,
            args,
            MEDIA_SORT,
        )?.use { cursor ->
            val idCol = cursor.getColumnIndexOrThrow(MediaStore.Video.Media._ID)
            val mimeCol = cursor.getColumnIndexOrThrow(MediaStore.Video.Media.MIME_TYPE)
            val nameCol = cursor.getColumnIndexOrThrow(MediaStore.Video.Media.DISPLAY_NAME)
            val durationCol = cursor.getColumnIndexOrThrow(MediaStore.Video.Media.DURATION)
            val addedCol = cursor.getColumnIndexOrThrow(MediaStore.Video.Media.DATE_ADDED)
            val modifiedCol = cursor.getColumnIndexOrThrow(MediaStore.Video.Media.DATE_MODIFIED)
            var count = 0
            while (cursor.moveToNext() && count < maxRows) {
                val id = cursor.getLong(idCol)
                val durationMs = cursor.getLong(durationCol)
                rows.add(
                    MediaRow(
                        id = id,
                        uri = Uri.withAppendedPath(
                            MediaStore.Video.Media.EXTERNAL_CONTENT_URI,
                            id.toString(),
                        ),
                        mime = cursor.getString(mimeCol) ?: "video/mp4",
                        name = cursor.getString(nameCol) ?: "video.mp4",
                        isVideo = true,
                        durationSec = if (durationMs > 0) durationMs / 1000.0 else 0.0,
                        recencySec = recencySeconds(
                            cursor.getLong(addedCol),
                            cursor.getLong(modifiedCol),
                        ),
                    ),
                )
                count += 1
            }
        }
        return rows
    }

    private fun isAllAlbums(albumId: String?): Boolean {
        if (albumId.isNullOrBlank()) return true
        return albumId == ALBUM_RECENTS || albumId == ALBUM_ALL
    }

    /** ColorOS may store DATE_ADDED in milliseconds while DATE_MODIFIED stays in seconds. */
    private fun epochSeconds(raw: Long): Long {
        if (raw <= 0L) return 0L
        return if (raw > 10_000_000_000L) raw / 1000L else raw
    }

    private fun recencySeconds(dateAdded: Long, dateModified: Long): Long {
        return maxOf(epochSeconds(dateAdded), epochSeconds(dateModified))
    }

    private fun writeThumb(uri: Uri): String? {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) return null
        return try {
            val bitmap = reactContext.contentResolver.loadThumbnail(uri, Size(320, 320), null)
            val dir = File(reactContext.cacheDir, "gallery-thumbs").apply { mkdirs() }
            val file = File(dir, "thumb-${uri.toString().hashCode()}.jpg")
            FileOutputStream(file).use { out ->
                bitmap.compress(Bitmap.CompressFormat.JPEG, 82, out)
            }
            bitmap.recycle()
            Uri.fromFile(file).toString()
        } catch (_: Exception) {
            null
        }
    }

    companion object {
        const val NAME = "GalleryRollPicker"
        private const val REQUEST_CODE = 27181
        private const val ALBUM_RECENTS = "recents"
        private const val ALBUM_ALL = "all"
        private const val MAX_MEDIA_WINDOW = 2000
        private const val MEDIA_SORT =
            "${MediaStore.MediaColumns.DATE_MODIFIED} DESC, ${MediaStore.MediaColumns.DATE_ADDED} DESC"
        private val GALLERY_PACKAGES = listOf(
            "com.coloros.gallery3d",
            "com.oplus.gallery",
            "com.oppo.gallery3d",
            "com.oneplus.gallery",
            "com.google.android.apps.photos",
            "com.sec.android.gallery3d",
            "com.miui.gallery",
            "com.android.gallery3d",
        )
    }
}
