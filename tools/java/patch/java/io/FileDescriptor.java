package java.io;

/** 표준 입출력만 나타냅니다. */
public final class FileDescriptor {
    public static final FileDescriptor in = new FileDescriptor();
    public static final FileDescriptor out = new FileDescriptor();
    public static final FileDescriptor err = new FileDescriptor();

    public FileDescriptor() {
    }

    public boolean valid() {
        return this == in || this == out || this == err;
    }

    public void sync() {
    }
}
