package expo.modules.cameralooks

import org.junit.Assert.assertEquals
import org.junit.Test

class PhoneSupportTest {
  @Test fun `a camera with 4K pictures gives every video size`() {
    val camera = listOf(4000 to 3000, 3840 to 2160, 2560 to 1440, 1920 to 1080, 1280 to 720)
    for (tier in PhoneSupport.TIERS) assertEquals(true, PhoneSupport.gives(camera, tier))
  }

  @Test fun `a large picture in another shape is not 4K video`() {
    val camera = listOf(4000 to 3000, 4096 to 2160, 1920 to 1080)
    assertEquals(false, PhoneSupport.gives(camera, 2160))
    assertEquals(true, PhoneSupport.gives(camera, 1080))
  }

  @Test fun `a larger picture gives a smaller video, and not the other way`() {
    assertEquals(true, PhoneSupport.gives(listOf(1920 to 1080), 720))
    assertEquals(false, PhoneSupport.gives(listOf(1280 to 720), 1080))
  }

  @Test fun `a size that is nearly 16 to 9 counts, also when it is given upright`() {
    assertEquals(true, PhoneSupport.gives(listOf(1920 to 1088), 1080))
    assertEquals(true, PhoneSupport.gives(listOf(1080 to 1920), 1080))
  }

  @Test fun `1440p needs a picture of exactly that size`() {
    // Asked for 2560x1440, a camera without it gives the next smaller picture. A larger one does not help.
    assertEquals(false, PhoneSupport.gives(listOf(3840 to 2160, 1920 to 1080), 1440))
    assertEquals(false, PhoneSupport.gives(listOf(2560 to 1920, 2560 to 1152), 1440))
    assertEquals(true, PhoneSupport.gives(listOf(2560 to 1440), 1440))
    assertEquals(true, PhoneSupport.gives(listOf(1440 to 2560), 1440))
  }

  @Test fun `the sizes of a real phone give every video size`() {
    // The 16:9 pictures that the cameras of one MediaTek phone list. Its encoders stop at 2560x1440.
    val camera = listOf(4096 to 2304, 3840 to 2160, 2560 to 1440, 1920 to 1088, 1920 to 1080, 1280 to 720, 640 to 360)
    for (tier in PhoneSupport.TIERS) assertEquals(true, PhoneSupport.gives(camera, tier))
  }

  @Test fun `a camera with no sizes gives nothing`() {
    assertEquals(false, PhoneSupport.gives(emptyList(), 720))
  }
}
