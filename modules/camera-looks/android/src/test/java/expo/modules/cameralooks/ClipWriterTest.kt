package expo.modules.cameralooks

import android.media.MediaCodecInfo.CodecProfileLevel
import org.junit.Assert.assertEquals
import org.junit.Test

class ClipWriterTest {
  @Test fun `a 4K video asks for the one level that can hold it`() {
    assertEquals(listOf(CodecProfileLevel.AVCLevel51), ClipWriter.highLevels(2160, sdk = 36))
  }

  @Test fun `a 1440p video takes level 5 from an encoder that stops there`() {
    assertEquals(listOf(CodecProfileLevel.AVCLevel51, CodecProfileLevel.AVCLevel5), ClipWriter.highLevels(1440, sdk = 36))
  }

  @Test fun `a smaller video also takes the lower levels of a small encoder`() {
    assertEquals(listOf(CodecProfileLevel.AVCLevel42, CodecProfileLevel.AVCLevel41, CodecProfileLevel.AVCLevel4), ClipWriter.highLevels(1080, sdk = 36))
    assertEquals(CodecProfileLevel.AVCLevel31, ClipWriter.highLevels(720, sdk = 36).last())
    // The wanted level stays first, so a phone that has it records as before.
    assertEquals(CodecProfileLevel.AVCLevel42, ClipWriter.highLevels(720, sdk = 36).first())
  }

  @Test fun `Android 7 does not ask for the High form`() {
    for (tier in PhoneSupport.TIERS) {
      assertEquals(emptyList<Int>(), ClipWriter.highLevels(tier, sdk = 24))
      assertEquals(emptyList<Int>(), ClipWriter.highLevels(tier, sdk = 25))
      assertEquals(true, ClipWriter.highLevels(tier, sdk = 26).isNotEmpty())
    }
  }
}
