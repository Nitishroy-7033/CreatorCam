package expo.modules.cameralooks

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class HdPhotoTest {
  @Test fun `what the maker states becomes a real size`() {
    assertEquals(8192 to 6144, HdPhoto.claimed(4096, 3072, "50M"))
    assertEquals(8160 to 6120, HdPhoto.claimed(4080, 3060, "50MP"))
    assertEquals(8000 to 6000, HdPhoto.claimed(4000, 3000, " 48m "))
    assertEquals(9248 to 6936, HdPhoto.claimed(4624, 3468, "64M"))
    assertEquals(12000 to 9000, HdPhoto.claimed(4000, 3000, "108M")) // 3x3
    assertEquals(16320 to 12240, HdPhoto.claimed(4080, 3060, "200M")) // 4x4
  }

  @Test fun `a statement that does not fit the camera is not used`() {
    assertNull(HdPhoto.claimed(4096, 3072, null))
    assertNull(HdPhoto.claimed(4096, 3072, ""))
    assertNull(HdPhoto.claimed(4096, 3072, "big"))
    assertNull(HdPhoto.claimed(4096, 3072, "13M")) // already the normal size
    assertNull(HdPhoto.claimed(4096, 3072, "80M"))
  }

  @Test fun `the largest photo of the private list is found`() {
    // Format, width, height, direction. The numbers of a real phone, with a RAW size and an input size added.
    val list = intArrayOf(33, 8000, 6000, 0, 33, 8160, 6120, 0, 32, 9000, 7000, 0, 33, 9000, 7000, 1)
    assertEquals(8160 to 6120, HdPhoto.largest(list))
    assertNull(HdPhoto.largest(intArrayOf()))
    assertNull(HdPhoto.largest(intArrayOf(33, 8000, 6000)))
  }
}
