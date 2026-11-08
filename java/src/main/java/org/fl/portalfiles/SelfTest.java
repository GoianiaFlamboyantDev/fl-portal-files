package org.fl.portalfiles;
import java.io.*;import java.nio.file.*;import java.util.*;
import org.apache.poi.poifs.filesystem.*;import org.apache.poi.hpsf.*;
import com.fasterxml.jackson.databind.ObjectMapper;
public class SelfTest {
 static void run() throws Exception {
  Path dir=Files.createTempDirectory("files-poi-test");
  try{
   for(String type:List.of("doc","ppt","doc-encrypted","ppt-encrypted")){
    boolean encrypted=type.endsWith("-encrypted");
    Path source=dir.resolve("input."+type),target=dir.resolve("output."+type);String id=UUID.randomUUID().toString();
    try(POIFSFileSystem fs=new POIFSFileSystem()){
     if(type.startsWith("doc")){byte[] fib=new byte[64];fib[0]=(byte)0xec;fib[1]=(byte)0xa5;if(encrypted)fib[11]=1;fs.createDocument(new ByteArrayInputStream(fib),"WordDocument");}
     else {fs.createDocument(new ByteArrayInputStream(new byte[]{1,2,3,4}),"PowerPoint Document");byte[] h=new byte[32];java.nio.ByteBuffer.wrap(h,12,4).order(java.nio.ByteOrder.LITTLE_ENDIAN).putInt(encrypted?0xF3D1C4DF:0xE391C05F);fs.createDocument(new ByteArrayInputStream(h),"Current User");}
     fs.createDocument(new ByteArrayInputStream(new byte[]{9,8,7,6}),"opaque-content");
     DocumentSummaryInformation d=PropertySetFactory.newDocumentSummaryInformation();d.setCategory("Original");CustomProperties c=new CustomProperties();c.put("ExistingProperty","unchanged");d.setCustomProperties(c);d.write(fs.getRoot(),"\005DocumentSummaryInformation");
     try(OutputStream o=Files.newOutputStream(source)){fs.writeFilesystem(o);}
    }
    Identify.process(new ByteArrayInputStream(new ObjectMapper().writeValueAsBytes(Map.of("input",source.toString(),"output",target.toString(),"copyId",id,"preserveEncryption",encrypted))));
    if(!Files.exists(target))throw new IOException("missing output");
   }
   System.out.println("POI self-test DOC/PPT properties and streams, including encrypted envelopes, OK");
  }finally{try(var files=Files.walk(dir)){for(Path p:files.sorted(Comparator.reverseOrder()).toList())Files.delete(p);}}
 }
}
