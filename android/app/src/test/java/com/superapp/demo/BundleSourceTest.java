package com.superapp.demo;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertNotEquals;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import java.util.Arrays;
import java.util.Collections;
import java.util.HashSet;
import java.util.List;

import org.junit.Test;

/** The pure rules in BundleSource: eviction order, pins and digests. Runs on the JVM. */
public class BundleSourceTest {
    private static BundleSource.Kept kept(String name, long size, long lastUsed) {
        return new BundleSource.Kept(name, size, lastUsed);
    }

    @Test
    public void evictsLeastRecentlyUsedBeyondTheFileCap() {
        List<String> evicted = BundleSource.evictions(
                Arrays.asList(kept("old", 1, 1), kept("new", 1, 3), kept("mid", 1, 2)),
                Collections.emptySet(), 2, 100);
        assertEquals(Collections.singletonList("old"), evicted);
    }

    @Test
    public void pinnedFilesStayEvenWhenOlder() {
        List<String> evicted = BundleSource.evictions(
                Arrays.asList(kept("pinnedOld", 10, 1), kept("fresh", 10, 9), kept("other", 10, 5)),
                new HashSet<>(Collections.singletonList("pinnedOld")), 2, 1000);
        assertEquals(Collections.singletonList("other"), evicted);
    }

    @Test
    public void pinnedFilesGoOnlyIfTheyAloneExceedTheCaps() {
        List<String> evicted = BundleSource.evictions(
                Arrays.asList(kept("a", 60, 2), kept("b", 60, 1), kept("c", 10, 3)),
                new HashSet<>(Arrays.asList("a", "b")), 10, 100);
        // a (pinned, newer) fits; b (pinned) does not; c (unpinned, small) still fits.
        assertEquals(Collections.singletonList("b"), evicted);
    }

    @Test
    public void oneLargeFileDoesNotPushOutSmallerOnes() {
        List<String> evicted = BundleSource.evictions(
                Arrays.asList(kept("small1", 10, 3), kept("huge", 500, 2), kept("small2", 10, 1)),
                Collections.emptySet(), 10, 100);
        assertEquals(Collections.singletonList("huge"), evicted);
    }

    @Test
    public void nothingIsEvictedUnderTheCaps() {
        assertTrue(BundleSource.evictions(
                Arrays.asList(kept("a", 1, 1), kept("b", 1, 2)), Collections.emptySet(), 64, 100).isEmpty());
    }

    @Test
    public void onePinPerBundleWhateverTheVersion() {
        assertEquals("https://h:4104/main.lynx.bundle",
                BundleSource.pinKey("https://h:4104/main.lynx.bundle?v=0.1.0&sha256=ab"));
        assertEquals(BundleSource.pinKey("http://h/a.bundle?v=1"), BundleSource.pinKey("http://h/a.bundle?v=2#x"));
        assertEquals("http://h/a.bundle", BundleSource.pinKey("http://h/a.bundle#frag"));
    }

    @Test
    public void readsTheDigestFromTheUrl() {
        String hex = "d639cd0d8c0df72096b80b0e26cdd4729155c0bcd58438f2ad432293cf7d616b";
        assertEquals(hex, BundleSource.expectedDigest("http://h/a?v=1&sha256=" + hex.toUpperCase()));
        assertEquals("invalid", BundleSource.expectedDigest("http://h/a?sha256=zz"));
        assertNull(BundleSource.expectedDigest("http://h/a?v=1"));
        assertNull(BundleSource.expectedDigest("http://h/a"));
    }

    @Test
    public void allVersionsOfABundleShareAFilePrefix() {
        String prefix = BundleSource.prefixFor("https://h/a.bundle?v=1&sha256=ab");
        assertEquals(17, prefix.length());
        assertTrue(prefix.endsWith("-"));
        assertEquals(prefix, BundleSource.prefixFor("https://h/a.bundle?v=2"));
        assertEquals(prefix, BundleSource.prefixFor("https://h/a.bundle"));
        assertNotEquals(prefix, BundleSource.prefixFor("https://h/b.bundle?v=1"));
    }
}
